/**
 * Conversion and validation for the new-project form.
 *
 * Pure and dependency-free at runtime so the client form and the server action
 * share one vocabulary of field names, values and messages. The server accepts
 * `createProjectWithRepository` input without format rules of its own (it
 * rejects a taken slug with CONFLICT and an owned-project limit with
 * QUOTA_EXCEEDED); the length and slug rules here are interface rules that keep
 * addresses routable and listings readable. The server stays authoritative for
 * conflicts, quotas, repository candidates and image ownership, which are shown
 * as recoverable errors with the input kept.
 *
 * A project is created with a repository. The repository comes from a short
 * lived candidate the server issued after GitHub authorization; the form only
 * ever submits a candidate id, never repository facts of its own.
 *
 * During beta the product policy is unlimited public and private projects for
 * everyone, free. The server's QUOTA_EXCEEDED, if it is ever answered, is a
 * limit on active owned projects and is shown as a recoverable error; the
 * backend owns that enforcement. No plan lookup, checkout or charge exists in
 * this interface.
 */
import type { ProjectKind, ProjectVisibility } from '@multiplayer/domain';
import { organizationProjectsPath } from './organization-project-form';
import {
  isPendingUploadRecordList,
  isProjectMediaList,
  parseImageSelections,
  parseOrderedMediaIds,
  validateImageSelections,
  type ImageSelection,
  type PendingUploadRecord,
  type ProjectMedia,
} from './project-media-form';

export const VISIBILITIES: readonly ProjectVisibility[] = ['PUBLIC', 'UNLISTED', 'PRIVATE'];
export const KINDS: readonly ProjectKind[] = ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'];

export const NAME_MAX = 80;
export const SLUG_MAX = 48;
export const TAGLINE_MAX = 160;
export const CATEGORY_MAX = 40;
export const LICENSE_MAX = 40;

/** Lowercase letters and digits, single dashes between groups. Routable in `/p/[slug]`. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ProjectField =
  | 'name'
  | 'slug'
  | 'tagline'
  | 'description'
  | 'visibility'
  | 'kind'
  | 'category'
  | 'license'
  | 'repository'
  | 'images';

/* Repository choice ----------------------------------------------------------- */

export type RepositoryVisibility = 'PUBLIC' | 'PRIVATE';

/** A repository the server has listed for this person, valid until `expiresAt` (ms since the epoch). */
export interface RepositoryChoice {
  id: string;
  fullName: string;
  defaultBranch: string;
  visibility: RepositoryVisibility;
  expiresAt: number;
  installationAccountLogin?: string;
}

/** What the page read before rendering the form. `returnStatus` is the `github` query value after the callback. */
export interface RepositorySetup {
  candidates: RepositoryChoice[];
  installationUrl: string | null;
  identityLogin: string | null;
  returnStatus: string | null;
}

export const GITHUB_CONNECTIONS_BASE = '/api/v1/github/connections';
export const REPOSITORY_START_URL = `${GITHUB_CONNECTIONS_BASE}/start`;
export const REPOSITORY_CANDIDATES_URL = `${GITHUB_CONNECTIONS_BASE}/candidates?purpose=project_creation`;
/**
 * One server verification per chosen candidate, before the details are enabled.
 * POST `{candidateId}`; the answer `{candidate}` carries freshly verified facts.
 * Listing or restoring a candidate never counts as this verification.
 */
export const REPOSITORY_VERIFY_URL = `${GITHUB_CONNECTIONS_BASE}/verify`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isRepositoryChoice(value: unknown): value is RepositoryChoice {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.fullName === 'string' &&
    typeof value.defaultBranch === 'string' &&
    (value.visibility === 'PUBLIC' || value.visibility === 'PRIVATE') &&
    typeof value.expiresAt === 'number' &&
    (value.installationAccountLogin === undefined || typeof value.installationAccountLogin === 'string')
  );
}

export function isRepositoryChoiceList(value: unknown): value is RepositoryChoice[] {
  return Array.isArray(value) && value.every(isRepositoryChoice);
}

/** True while the candidate can still be submitted. */
export function isLiveChoice(choice: Pick<RepositoryChoice, 'expiresAt'>, now = Date.now()): boolean {
  return Number.isFinite(choice.expiresAt) && choice.expiresAt > now;
}

/** The chosen candidate, only while it is still listed and not expired. */
export function liveRepositoryChoice(
  candidates: readonly RepositoryChoice[],
  selectedId: string,
  now = Date.now(),
): RepositoryChoice | null {
  if (!selectedId) return null;
  return candidates.find((choice) => choice.id === selectedId && isLiveChoice(choice, now)) ?? null;
}

/** A public project must sit on a public repository; unlisted and private projects may use either. */
export function repositoryAllowedFor(visibility: string, repository: Pick<RepositoryChoice, 'visibility'>): boolean {
  return visibility !== 'PUBLIC' || repository.visibility === 'PUBLIC';
}

/** Why the chosen repository cannot be used with the chosen visibility, or null when it can. */
export function repositoryVisibilityProblem(
  visibility: string,
  repository: Pick<RepositoryChoice, 'visibility' | 'fullName'>,
): string | null {
  if (repositoryAllowedFor(visibility, repository)) return null;
  return `${repository.fullName} is private. A public project needs a public repository; choose a public repository or make the project unlisted or private.`;
}

/* Values ------------------------------------------------------------------------ */

export interface ProjectFormValues {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  visibility: string;
  kind: string;
  category: string;
  license: string;
  /** Id of the repository candidate the person chose. */
  repositoryCandidateId: string;
  /** JSON array of media ids in gallery order; the first is the cover. */
  orderedMediaIds: string;
  /** JSON array of `ImageSelection`, one per id in `orderedMediaIds`. */
  imageDetails: string;
}

export interface ProjectFieldError {
  field: ProjectField;
  message: string;
}

/**
 * `transport`: the request never got an answer, so whether the project was
 * created is unknown. `repository`: the chosen candidate was not accepted (it
 * expired, was withdrawn, changed identity or does not fit the visibility); the
 * form asks for a fresh confirmed choice and keeps everything else. `conflict`
 * is only the taken address. `stale`: the server refused because its state no
 * longer matches the request in a way that is neither the address nor the
 * repository; the form asks for a reload before any retry, since an earlier
 * attempt may have succeeded.
 */
export type ProjectRejection = 'conflict' | 'quota' | 'forbidden' | 'invalid' | 'transport' | 'repository' | 'stale';

/**
 * State returned by the create action to `useActionState`. Serializable on purpose.
 *
 * `created` is returned by the server action only after the backend confirmed
 * the creation and the caches were revalidated. It is the sole signal on which
 * the form clears its draft and moves on; nothing is inferred from the address
 * bar, a list or a cache. `imageDetailsApplied` is false when the project exists
 * but the image words and order submitted with it were not applied, so they must
 * be checked and saved on the project's images page.
 */
export type ProjectFormState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: ProjectFieldError[]; values: ProjectFormValues }
  | { status: 'rejected'; reason: ProjectRejection; message: string; values: ProjectFormValues }
  | {
      status: 'created';
      projectSlug: string;
      imageDetailsApplied: boolean;
      message: string | null;
      /**
       * Set by the organization route's action only, from the organization it
       * confirmed the project belongs to. Decides where a confirmed creation goes.
       */
      organizationSlug?: string;
    };

/**
 * Where the form goes after a confirmed creation. A personal creation opens the
 * project; an organization creation opens the organization's project list. When
 * the submitted image details were not applied, both open the project's images
 * page for recovery; an organization creation also names the organization so
 * that page can verify it against the persisted project and offer the way back.
 */
export function createdProjectHref(state: Extract<ProjectFormState, { status: 'created' }>): string {
  const base = `/p/${encodeURIComponent(state.projectSlug)}`;
  if (!state.imageDetailsApplied) {
    return state.organizationSlug
      ? `${base}/images?creationRecovered=1&organization=${encodeURIComponent(state.organizationSlug)}`
      : `${base}/images?creationRecovered=1`;
  }
  return state.organizationSlug ? organizationProjectsPath(state.organizationSlug) : base;
}

/** Exactly the project fields `createProjectWithRepository` accepts, with optional keys present only when set. */
export interface CreateProjectInput {
  name: string;
  slug: string;
  tagline: string;
  descriptionMarkdown: string;
  visibility: ProjectVisibility;
  kind: ProjectKind;
  category?: string;
  licenseSpdx?: string;
}

export type ProjectValidation =
  | {
      ok: true;
      input: CreateProjectInput;
      repositoryCandidateId: string;
      orderedMediaIds: string[];
      imageDetails: ImageSelection[];
    }
  | { ok: false; errors: ProjectFieldError[] };

/**
 * Facts the validator cannot read from the form values alone. The client passes
 * the candidate the server verified for the current choice; the server passes
 * the record it read. Without a repository the validator only checks that an id
 * was submitted.
 */
export interface ProjectValidationContext {
  repository?: Pick<RepositoryChoice, 'visibility' | 'fullName' | 'expiresAt'> | null;
  now?: number;
}

export function fieldId(field: ProjectField): string {
  return `project-${field}`;
}

export function emptyProjectFormValues(): ProjectFormValues {
  return {
    name: '',
    slug: '',
    tagline: '',
    description: '',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
    category: '',
    license: '',
    repositoryCandidateId: '',
    orderedMediaIds: '[]',
    imageDetails: '[]',
  };
}

/** Address derived from a name: lowercase ASCII, single dashes, never starting or ending with one. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

/**
 * The slug follows the name until the person edits it. A deliberately edited
 * slug is never overwritten by a later name change; clearing the slug hands it
 * back to derivation.
 */
export function deriveSlug(name: string, currentSlug: string, slugEdited: boolean): string {
  if (slugEdited && currentSlug.trim().length > 0) return currentSlug;
  return slugify(name);
}

/** True when the stored slug is not simply the derivation of the stored name. */
export function isSlugCustom(values: Pick<ProjectFormValues, 'name' | 'slug'>): boolean {
  const slug = values.slug.trim();
  return slug.length > 0 && slug !== slugify(values.name);
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Raw strings exactly as submitted, so a failed submission can be shown back unchanged. */
export function readProjectFormValues(formData: FormData): ProjectFormValues {
  return {
    name: text(formData, 'name'),
    slug: text(formData, 'slug'),
    tagline: text(formData, 'tagline'),
    description: text(formData, 'description'),
    visibility: text(formData, 'visibility'),
    kind: text(formData, 'kind'),
    category: text(formData, 'category'),
    license: text(formData, 'license'),
    repositoryCandidateId: text(formData, 'repositoryCandidateId'),
    orderedMediaIds: text(formData, 'orderedMediaIds'),
    imageDetails: text(formData, 'imageDetails'),
  };
}

function isVisibility(value: string): value is ProjectVisibility {
  return (VISIBILITIES as readonly string[]).includes(value);
}

function isKind(value: string): value is ProjectKind {
  return (KINDS as readonly string[]).includes(value);
}

export function validateProjectForm(values: ProjectFormValues, context: ProjectValidationContext = {}): ProjectValidation {
  const errors: ProjectFieldError[] = [];
  const now = context.now ?? Date.now();

  const repositoryCandidateId = values.repositoryCandidateId.trim();
  if (!repositoryCandidateId) {
    errors.push({ field: 'repository', message: 'Choose the GitHub repository this project is built from.' });
  } else if (context.repository === null) {
    errors.push({
      field: 'repository',
      message: 'That repository choice is no longer available. Reload choices and choose again.',
    });
  } else if (context.repository) {
    if (!isLiveChoice(context.repository, now)) {
      errors.push({ field: 'repository', message: 'That repository choice expired. Reload choices and choose again.' });
    } else {
      const problem = repositoryVisibilityProblem(values.visibility.trim(), context.repository);
      if (problem) errors.push({ field: 'repository', message: problem });
    }
  }

  const name = values.name.trim();
  if (!name) errors.push({ field: 'name', message: 'Give the project a name.' });
  else if (name.length > NAME_MAX) errors.push({ field: 'name', message: `Keep the name to ${NAME_MAX} characters.` });

  const slug = values.slug.trim();
  if (!slug) errors.push({ field: 'slug', message: 'Choose an address for the project.' });
  else if (slug.length > SLUG_MAX) errors.push({ field: 'slug', message: `Keep the address to ${SLUG_MAX} characters.` });
  else if (!SLUG_PATTERN.test(slug)) {
    errors.push({ field: 'slug', message: 'Use lowercase letters, numbers and single dashes, for example night-market.' });
  }

  const tagline = values.tagline.trim();
  if (!tagline) errors.push({ field: 'tagline', message: 'Write a one-line tagline; it is shown in Explore.' });
  else if (tagline.length > TAGLINE_MAX) {
    errors.push({ field: 'tagline', message: `Keep the tagline to ${TAGLINE_MAX} characters.` });
  }

  const visibility = values.visibility.trim();
  if (!isVisibility(visibility)) errors.push({ field: 'visibility', message: 'Choose who can see the project.' });
  const kind = values.kind.trim();
  if (!isKind(kind)) errors.push({ field: 'kind', message: 'Choose what kind of project this is.' });

  const category = values.category.trim();
  if (category.length > CATEGORY_MAX) {
    errors.push({ field: 'category', message: `Keep the category to ${CATEGORY_MAX} characters.` });
  }
  const license = values.license.trim();
  if (license.length > LICENSE_MAX) {
    errors.push({ field: 'license', message: `Keep the license identifier to ${LICENSE_MAX} characters.` });
  }

  const orderedMediaIds = parseOrderedMediaIds(values.orderedMediaIds);
  const imageDetails = parseImageSelections(values.imageDetails);
  if (!orderedMediaIds || !imageDetails) {
    errors.push({ field: 'images', message: 'The image list could not be read. Reload the page; uploaded images stay staged.' });
  } else {
    const images = validateImageSelections(imageDetails, orderedMediaIds);
    for (const message of images.list) errors.push({ field: 'images', message });
    for (const item of images.items) errors.push({ field: 'images', message: item.message });
  }

  if (errors.length > 0 || !isVisibility(visibility) || !isKind(kind) || !orderedMediaIds || !imageDetails) {
    return { ok: false, errors };
  }
  const input: CreateProjectInput = {
    name,
    slug,
    tagline,
    descriptionMarkdown: values.description,
    visibility,
    kind,
  };
  if (category) input.category = category;
  if (license) input.licenseSpdx = license;
  return { ok: true, input, repositoryCandidateId, orderedMediaIds, imageDetails };
}

/* Draft kept across GitHub authorization ---------------------------------------- */

/** The subset of `Storage` the draft needs, so tests can pass a plain object. */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * What survives the round trip to GitHub: the typed values, whether the address
 * was edited by hand, and the metadata of staged images. Never file bytes,
 * tokens or credentials; image bytes stay on the server under their media id.
 */
export interface ProjectDraft {
  version: 1;
  values: ProjectFormValues;
  slugEdited: boolean;
  images: ProjectMedia[];
  /**
   * Full name of the chosen repository. Candidate ids change after every GitHub
   * round trip; the name lets the form re-select the same repository from a
   * fresh list instead of asking again.
   */
  repositoryFullName: string | null;
  /**
   * Uploads that reached the server without a confirmed answer: key, name and
   * size only. After the round trip they are shown without their file so the
   * same key can be recovered from the staging area instead of re-uploading
   * under a new one.
   */
  pendingUploads: PendingUploadRecord[];
  savedAt: number;
}

const DRAFT_VERSION = 1;

/** Every form field present as a string; the shape the draft and the creation return record store. */
export function isFormValues(value: unknown): value is ProjectFormValues {
  if (!isRecord(value)) return false;
  return (Object.keys(emptyProjectFormValues()) as (keyof ProjectFormValues)[]).every(
    (key) => typeof value[key] === 'string',
  );
}

export function readProjectDraft(storage: DraftStorage, key: string): ProjectDraft | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== DRAFT_VERSION ||
      !isFormValues(parsed.values) ||
      typeof parsed.slugEdited !== 'boolean' ||
      !isProjectMediaList(parsed.images) ||
      (parsed.repositoryFullName != null && typeof parsed.repositoryFullName !== 'string') ||
      (parsed.pendingUploads !== undefined && !isPendingUploadRecordList(parsed.pendingUploads)) ||
      typeof parsed.savedAt !== 'number'
    ) {
      return null;
    }
    return {
      version: DRAFT_VERSION,
      values: parsed.values,
      slugEdited: parsed.slugEdited,
      images: parsed.images,
      repositoryFullName: typeof parsed.repositoryFullName === 'string' ? parsed.repositoryFullName : null,
      pendingUploads: isPendingUploadRecordList(parsed.pendingUploads) ? parsed.pendingUploads : [],
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function writeProjectDraft(
  storage: DraftStorage,
  key: string,
  draft: Omit<ProjectDraft, 'version' | 'savedAt'>,
  now = Date.now(),
): boolean {
  const record: ProjectDraft = { version: DRAFT_VERSION, savedAt: now, ...draft };
  try {
    storage.setItem(key, JSON.stringify(record));
    return true;
  } catch {
    /* Storage full or unavailable: the form still works, only the round trip loses the draft. */
    return false;
  }
}

export function clearProjectDraft(storage: DraftStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* Nothing to clear. */
  }
}

/**
 * Draft values laid over what is on screen without clearing anything typed:
 * a draft field is used only where the current field still holds its default.
 */
export function mergeDraftValues(current: ProjectFormValues, draft: ProjectFormValues): ProjectFormValues {
  const defaults = emptyProjectFormValues();
  const merged = { ...current };
  for (const key of Object.keys(defaults) as (keyof ProjectFormValues)[]) {
    if (current[key] === defaults[key] && draft[key] !== defaults[key]) merged[key] = draft[key];
  }
  return merged;
}

/* Copy ---------------------------------------------------------------------------- */

/**
 * The only cost facts this form states: the beta promise for public projects
 * and free joining. After-beta creator plans belong to the pricing page, so no
 * price or slot count is named here. Nothing in this interface reads a plan,
 * counts slots or opens a checkout.
 */
export const CREATOR_PLAN_LINES: readonly string[] = [
  'Public projects created during beta stay free.',
  'Joining a project is free.',
];

/** The beta terms in plain words. The stay-free promise is public-only; private projects get no such promise. */
export const CREATOR_PLAN_STATUS =
  'Free during beta, with no project limit. Public projects created now stay free after it.';

/** The repository rule in one line, shown at the top of the first step. */
export const REPOSITORY_RULE = 'Created from one GitHub repository you own.';

/**
 * The commercial consequence of creating this project, in one line. During
 * beta creation is free and unlimited for every visibility and kind, and it
 * starts no plan. Kind never changes the answer: an open-source kind is not a
 * discount and a commercial kind is not a charge. The public-only stay-free
 * promise is stated separately (CREATOR_PLAN_STATUS); after-beta pricing
 * belongs to the pricing page.
 */
export function pricingSentence(_values: Pick<ProjectFormValues, 'visibility' | 'kind'>): string {
  return 'Unlimited public and private projects, free during beta.';
}

/** Words the server uses, today and in known earlier versions, when the repository side of a request failed. */
const REPOSITORY_WORDS = /repositor|candidate|github|installation|identity/i;
/** Words that name the address itself. */
const SLUG_WORDS = /\bslug\b|address/i;

/**
 * Whether a rejection is about the repository, the address, or something else,
 * from the structured detail when the server sends one and from the message
 * otherwise. Detail keys `field`, `reason`, `subject` and `target` are read;
 * a value of `repository` or `slug` decides. Known repository and address
 * messages are recognised so an older server is still classified safely.
 */
export function rejectionSubject(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): 'repository' | 'slug' | 'other' {
  for (const key of ['field', 'reason', 'subject', 'target']) {
    const value = details[key];
    if (value === 'repository' || value === 'repositoryCandidateId' || value === 'candidate') return 'repository';
    if (value === 'slug') return 'slug';
  }
  if (details.repository !== undefined || details.candidateId !== undefined) return 'repository';
  if (/REPOSITORY|CANDIDATE|GONE|EXPIRED/.test(code)) return 'repository';
  if (REPOSITORY_WORDS.test(message)) return 'repository';
  if (SLUG_WORDS.test(message)) return 'slug';
  return 'other';
}

/**
 * Server rejection codes from `createProjectWithRepository`, worded for the
 * form. A conflict is called a taken address only when it is about the
 * address; a conflict or invalid input about the repository asks for a fresh
 * confirmed choice; any other conflict asks for a reload before a retry, so a
 * request that may already have succeeded is not simply repeated.
 */
export function rejectionMessage(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): { reason: ProjectRejection; message: string } {
  const subject = rejectionSubject(code, message, details);
  if (subject === 'repository') {
    return {
      reason: 'repository',
      message: message || 'The chosen repository could not be used. Reload choices and confirm a repository again.',
    };
  }
  if (code === 'CONFLICT') {
    if (subject === 'slug') {
      return { reason: 'conflict', message: 'That address is already taken. Choose a different slug.' };
    }
    return {
      reason: 'stale',
      message:
        message ||
        'The server refused the request because its records changed. Reload the repository choices and check your projects before trying again.',
    };
  }
  if (code === 'QUOTA_EXCEEDED') {
    // The server counts active owned projects. Beta policy sets no project cap, so this
    // is only shown if the server answers it; the interface has no archive action to
    // offer and names no plan.
    const used = typeof details.used === 'number' ? details.used : null;
    const max = typeof details.max === 'number' ? details.max : null;
    return {
      reason: 'quota',
      message:
        used !== null && max !== null
          ? `Your account can own ${max} active ${max === 1 ? 'project' : 'projects'} and already owns ${used}.`
          : 'Your account has reached its limit of active projects.',
    };
  }
  if (code === 'FORBIDDEN') return { reason: 'forbidden', message: message || 'You are not allowed to create this project.' };
  if (code === 'NOT_FOUND') {
    return {
      reason: 'repository',
      message: message || 'The chosen repository could not be used. Reload choices and confirm a repository again.',
    };
  }
  return { reason: 'invalid', message: message || 'The server did not accept the project.' };
}
