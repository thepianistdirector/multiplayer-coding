import { isDomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import {
  ASSOCIATION_UNCONFIRMED_MESSAGE,
  projectAssociationConfirmed,
  type FixedOrganization,
} from './organization-project-form';
import {
  readProjectFormValues,
  rejectionMessage,
  validateProjectForm,
  type ProjectFieldError,
  type ProjectFormState,
  type ProjectFormValues,
} from './project-create-form';

type CreatedProject = Awaited<ReturnType<AppContract['createProjectWithRepository']>>;
type Failure = Extract<ProjectFormState, { status: 'invalid' | 'rejected' }>;
export type ProjectCreateActionResult = Failure | (CreatedProject & {
  status: 'success';
  /** False for a recovered creation whose attached image details were not edited. */
  imageDetailsApplied: boolean;
  message: string | null;
});

const RETRY_MESSAGE = 'The request did not receive a confirmed result. Check your projects and reload repository choices before retrying; your entries are kept.';
const RECOVERED_MESSAGE = 'The project exists, but the submitted image details could not be confirmed. Review its saved gallery before applying your earlier edits.';

/** Only locally defined messages cross this boundary; provider error text/details never do. */
function rejection(error: unknown, values: ProjectFormValues, phase: 'media' | 'create'): Failure {
  if (!isDomainError(error)) return { status: 'rejected', reason: 'transport', message: RETRY_MESSAGE, values };
  if (phase === 'media') {
    if (['INVALID_INPUT', 'NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'].includes(error.code)) {
      return { status: 'invalid', errors: [{ field: 'images', message: 'The selected uploads could not be updated. Reload uploaded images and review their details.' }], values };
    }
    return { status: 'rejected', reason: 'transport', message: RETRY_MESSAGE, values };
  }
  // These exact domain messages are emitted by the repository-first core, not a provider response.
  const known: Record<string, { reason: 'repository' | 'stale' | 'conflict'; message: string }> = {
    'Project slug taken': { reason: 'conflict', message: 'That address is already taken. Choose a different slug.' },
    'GitHub repository identity changed': { reason: 'repository', message: 'The repository changed since it was chosen. Reload choices and confirm it again.' },
    'GitHub repository candidate is invalid or expired': { reason: 'repository', message: 'That repository choice is no longer available. Reload choices and confirm it again.' },
    'Public projects require a public GitHub repository': { reason: 'repository', message: 'A public project needs a public repository. Choose a public repository or change project visibility.' },
    'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.': { reason: 'repository', message: 'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.' },
    'This repository choice was already used for a different project': { reason: 'stale', message: 'This repository choice already created a project with different details. Check your projects before starting another creation.' },
    'The previously created project could not be recovered': { reason: 'stale', message: 'The earlier creation could not be recovered. Check your projects and reload choices before retrying.' },
  };
  const classified = Object.hasOwn(known, error.message) ? known[error.message] : undefined;
  if (classified) return { status: 'rejected', ...classified, values };
  if (error.code === 'QUOTA_EXCEEDED') {
    const counts: Record<string, number> = {};
    for (const key of ['used', 'max']) {
      const value = error.details[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) counts[key] = value;
    }
    return { status: 'rejected', ...rejectionMessage(error.code, '', counts), values };
  }
  if (['FORBIDDEN', 'PRIVATE_PROJECT', 'UNAUTHORIZED'].includes(error.code)) {
    return { status: 'rejected', reason: 'forbidden', message: 'This account cannot create the project. Check your sign-in and repository access.', values };
  }
  if (error.code === 'CONFLICT') {
    return { status: 'rejected', reason: 'stale', message: 'The server records changed. Check your projects and reload choices before retrying.', values };
  }
  if (error.code === 'NOT_FOUND') {
    return { status: 'invalid', errors: [{ field: 'images', message: 'A selected upload is no longer available. Reload uploaded images before trying again.' }], values };
  }
  if (error.code === 'INVALID_INPUT') {
    return { status: 'rejected', reason: 'invalid', message: 'The server did not accept these details. Review the repository and image selections.', values };
  }
  return { status: 'rejected', reason: 'transport', message: RETRY_MESSAGE, values };
}

function imageTextValid(text: string, limit: number): boolean {
  const points = [...text];
  return points.length <= limit && !points.some(point => {
    const code = point.codePointAt(0)!;
    return code === 0 || (code >= 0xd800 && code <= 0xdfff);
  });
}

/**
 * The caller authenticates actorId; Next redirects/revalidation stay outside this helper.
 *
 * `organization` is the trusted fixed target the caller derived from its route and
 * fresh membership reads, never from the form; the form's fields about an
 * organization are not read at all. With it the project is created inside that
 * organization, and only a returned project carrying exactly that association is
 * a success. Without it the creation is personal and only a project without an
 * organization is a success. A mismatch is reported as a stale refusal so the
 * form asks for a reload and a check of the projects instead of repeating.
 */
export async function runProjectCreateAction(
  app: AppContract,
  actorId: string,
  formData: FormData,
  organization: FixedOrganization | null = null,
): Promise<ProjectCreateActionResult> {
  const values = readProjectFormValues(formData);
  // Do not supply a live candidate here: a completed creation can replay after its candidate expires.
  const parsed = validateProjectForm(values);
  if (!parsed.ok) return { status: 'invalid', errors: parsed.errors, values };
  const errors: ProjectFieldError[] = [];
  if (parsed.imageDetails.some(row => !imageTextValid(row.altText, 300) || !imageTextValid(row.caption, 500))) {
    errors.push({ field: 'images', message: 'Keep alternative text to 300 characters and captions to 500, without unsupported text.' });
  }
  if (errors.length) return { status: 'invalid', errors, values };

  const project = organization ? { ...parsed.input, organizationId: organization.id } : parsed.input;
  const input = { project, repositoryCandidateId: parsed.repositoryCandidateId, orderedMediaIds: parsed.orderedMediaIds };
  let imageDetailsApplied = true;
  let phase: 'media' | 'create' = 'media';
  try {
    if (parsed.orderedMediaIds.length) {
      const stagedIds = new Set((await app.listStagedProjectMedia(actorId)).map(image => image.id));
      if (parsed.orderedMediaIds.every(id => stagedIds.has(id))) {
        try {
          await app.updateStagedProjectMediaDetails(actorId, parsed.imageDetails);
        } catch (error) {
          // Another identical create may have attached these rows after our read. Only a
          // disappeared selection may enter replay; persistence/other failures stop creation.
          if (!isDomainError(error) || error.code !== 'NOT_FOUND') throw error;
          const remaining = new Set((await app.listStagedProjectMedia(actorId)).map(image => image.id));
          if (parsed.orderedMediaIds.every(id => remaining.has(id))) throw error;
          imageDetailsApplied = false;
        }
      } else {
        // Missing means attached, expired, deleted, or foreign. Do not guess which or mutate
        // a partial set; the atomic core either recovers this exact intent or refuses it.
        imageDetailsApplied = false;
      }
    }
    phase = 'create';
    const result = await app.createProjectWithRepository(actorId, input);
    if (!projectAssociationConfirmed(result.project, organization)) {
      // A project outside the bound target (or none) is not this creation. Nothing here
      // falls back to a personal result; the form asks for a reload and a check.
      return { status: 'rejected', reason: 'stale', message: ASSOCIATION_UNCONFIRMED_MESSAGE, values };
    }
    if (parsed.orderedMediaIds.length) {
      try {
        const gallery = await app.listProjectMedia(result.project.slug, actorId);
        // A concurrent creator can change staging while the provider is read.
        // Only the final authoritative gallery can confirm the submitted details.
        imageDetailsApplied = gallery.length === parsed.imageDetails.length && gallery.every((image, index) => {
          const submitted = parsed.imageDetails[index]!;
          return image.id === submitted.id && image.altText === submitted.altText &&
            image.caption === submitted.caption && image.isReference === submitted.isReference;
        });
      } catch {
        // Creation already succeeded. Preserve the draft for explicit gallery recovery
        // instead of turning a failed readback into a claim that creation failed.
        imageDetailsApplied = false;
      }
    }
    return { status: 'success', ...result, imageDetailsApplied, message: imageDetailsApplied ? null : RECOVERED_MESSAGE };
  } catch (error) {
    return rejection(error, values, phase);
  }
}
