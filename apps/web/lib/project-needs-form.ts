import { DomainError } from '@multiplayer/domain';
import type {
  AppContract,
  ProjectNeedContent,
  ProjectNeedDestination,
  ProjectNeedKind,
  ProjectNeedStatus,
  ProjectNeedView,
  PublicProjectNeedSummary,
} from '@multiplayer/server';
import { isFrameworkControlError } from './conversation-form';

export const needKinds = [
  'DEVELOPMENT',
  'DESIGN',
  'DOCUMENTATION',
  'TESTING',
  'OTHER',
] as const satisfies readonly ProjectNeedKind[];
export const needLabel = (value: string) => value.charAt(0) + value.slice(1).toLowerCase();
export type NeedFields = { kind: string; summary: string; skills: string; destination: string };
export const emptyNeedFields: NeedFields = {
  kind: 'DEVELOPMENT',
  summary: '',
  skills: '',
  destination: '',
};
export function fieldsForNeed(need: ProjectNeedView, slug: string): NeedFields {
  const target = need.content.destination;
  const path =
    target.kind === 'PROJECT'
      ? ''
      : `/p/${slug}/${({ TASK: 'tasks', PROPOSAL: 'proposals', CHANNEL: 'channels' } as const)[target.kind]}/${target.id}`;
  return {
    kind: need.content.kind,
    summary: need.content.summary,
    skills: need.content.skills.join('\n'),
    destination: path,
  };
}
export function readNeedFields(data: FormData): NeedFields {
  const read = (key: string) => (typeof data.get(key) === 'string' ? String(data.get(key)) : '');
  return {
    kind: read('kind'),
    summary: read('summary'),
    skills: read('skills'),
    destination: read('destination'),
  };
}
class NeedInputError extends Error {
  constructor(
    public field: keyof NeedFields,
    message: string,
  ) {
    super(message);
  }
}
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
function validText(text: string, max: number) {
  return (
    !text.includes('\0') &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text) &&
    Array.from(text).length <= max
  );
}
/** Parse exact own routes before URL normalization can erase dot segments or escapes. */
export function parseNeedDestination(
  input: string,
  slug: string,
  trustedOrigin: string,
): ProjectNeedDestination {
  const fail = (): never => {
    throw new NeedInputError(
      'destination',
      'Use a project, quest, proposal or conversation link from this project.',
    );
  };
  if (!input) return { kind: 'PROJECT' };
  if (input.trim() !== input || /[\\%?#\s]/u.test(input)) return fail();
  let path = input;
  if (!input.startsWith('/')) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return fail();
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.origin !== new URL(trustedOrigin).origin
    )
      return fail();
    // Requiring the canonical serialization also rejects raw dot segments and misleading authority syntax.
    if (url.href !== input) return fail();
    path = url.pathname;
  }
  if (path === `/projects/${slug}`) return { kind: 'PROJECT' };
  const parts = path.split('/');
  if (parts.length !== 5 || parts[0] !== '' || parts[1] !== 'p' || parts[2] !== slug) return fail();
  const target = parts[4] ?? '';
  if (!idPattern.test(target) || target === '.' || target === '..') return fail();
  if (!['tasks', 'proposals', 'channels'].includes(parts[3] ?? '')) return fail();
  const kind = ({ tasks: 'TASK', proposals: 'PROPOSAL', channels: 'CHANNEL' } as const)[
    parts[3] as 'tasks'
  ];
  if (!kind) return fail();
  return { kind, id: target };
}
export function parseNeedFields(
  fields: NeedFields,
  slug: string,
  origin: string,
): ProjectNeedContent {
  if (!needKinds.includes(fields.kind as ProjectNeedKind))
    throw new NeedInputError('kind', 'Choose a need kind.');
  if (!validText(fields.summary, 500) || !fields.summary.trim())
    throw new NeedInputError('summary', 'Enter a summary of 1–500 characters.');
  const skills = fields.skills.trim()
    ? fields.skills.split(/\r?\n/).map((label) => label.trim())
    : [];
  if (skills.length > 12 || skills.some((label) => !label || !validText(label, 60)))
    throw new NeedInputError(
      'skills',
      'Use up to 12 skills on separate lines, each 1–60 characters.',
    );
  return {
    kind: fields.kind as ProjectNeedKind,
    summary: fields.summary,
    skills,
    destination: parseNeedDestination(fields.destination, slug, origin),
  };
}
export type NeedAttempt = { actorId: string; slug: string } & (
  | { kind: 'create'; requestKey: string; fields: NeedFields }
  | { kind: 'update'; id: string; expectedRevision: number; fields: NeedFields }
  | { kind: 'status'; id: string; expectedRevision: number; status: ProjectNeedStatus }
);
export type NeedResult = {
  status: 'saved' | 'current' | 'invalid' | 'rejected' | 'uncertain' | 'absent';
  message: string;
  need?: ProjectNeedView;
  field?: keyof NeedFields;
};
export type NeedAction = (attempt: NeedAttempt, checkOnly: boolean) => Promise<NeedResult>;
type NeedApp = Pick<
  AppContract,
  | 'getPublicProject'
  | 'capabilitiesFor'
  | 'publishProjectNeed'
  | 'updateProjectNeed'
  | 'setProjectNeedStatus'
  | 'getProjectNeed'
  | 'findCreatedProjectNeed'
>;
export async function runNeedAction(
  attempt: NeedAttempt,
  checkOnly: boolean,
  deps: {
    actorId(): Promise<string | null>;
    app(): Promise<NeedApp>;
    origin: string;
    revalidate(slug: string): void;
  },
): Promise<NeedResult> {
  let app: NeedApp | undefined;
  let writeReturned = false;
  try {
    if (
      !attempt ||
      !['create', 'update', 'status'].includes(attempt.kind) ||
      typeof checkOnly !== 'boolean' ||
      typeof attempt.actorId !== 'string' ||
      typeof attempt.slug !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*$/.test(attempt.slug)
    )
      return { status: 'invalid', message: 'Invalid need request.' };
    if ((await deps.actorId()) !== attempt.actorId)
      return {
        status: 'rejected',
        message:
          'Your signed-in account changed. Your entries are kept; reload when you are ready to use the current account.',
      };
    app = await deps.app();
    const project = await app.getPublicProject(attempt.slug, attempt.actorId);
    if (!(await app.capabilitiesFor(attempt.actorId, project)).has('project.configure'))
      return {
        status: 'rejected',
        message: 'Project editing access is unavailable. Your entries are kept.',
      };
    if (checkOnly) {
      const need =
        attempt.kind === 'create'
          ? await app.findCreatedProjectNeed(attempt.actorId, attempt.slug, attempt.requestKey)
          : await app.getProjectNeed(attempt.slug, attempt.id, attempt.actorId);
      return need
        ? {
            status: 'current',
            message: 'Current saved need loaded. Your entries are kept; compare them below.',
            need,
          }
        : {
            status: 'absent',
            message:
              'This creation is not saved. Retry sends the original entries with the same request key.',
          };
    }
    let saved: ProjectNeedView;
    if (attempt.kind === 'status')
      saved = await app.setProjectNeedStatus(attempt.actorId, attempt.slug, attempt.id, {
        expectedRevision: attempt.expectedRevision,
        status: attempt.status,
      });
    else {
      if (
        !attempt.fields ||
        Object.values(attempt.fields).some((value) => typeof value !== 'string') ||
        ['kind', 'summary', 'skills', 'destination'].some(
          (key) => !Object.hasOwn(attempt.fields, key),
        )
      )
        return { status: 'invalid', message: 'Invalid need entries.' };
      const content = parseNeedFields(attempt.fields, attempt.slug, deps.origin);
      saved =
        attempt.kind === 'create'
          ? (
              await app.publishProjectNeed(attempt.actorId, attempt.slug, {
                requestKey: attempt.requestKey,
                content,
              })
            ).need
          : await app.updateProjectNeed(attempt.actorId, attempt.slug, attempt.id, {
              expectedRevision: attempt.expectedRevision,
              content,
            });
    }
    writeReturned = true;
    const need = await app.getProjectNeed(attempt.slug, saved.id, attempt.actorId);
    deps.revalidate(attempt.slug);
    return {
      status: need.revision === saved.revision ? 'saved' : 'current',
      message:
        need.revision === saved.revision
          ? 'Saved and confirmed. Your entries are kept.'
          : 'The need changed again after saving. Current saved state is shown; your entries are kept.',
      need,
    };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    if (writeReturned)
      return {
        status: 'uncertain',
        message:
          'The write returned, but current saved state could not be confirmed. Check saved state; your original attempt and entries are kept.',
      };
    if (error instanceof NeedInputError)
      return { status: 'invalid', message: error.message, field: error.field };
    if (error instanceof DomainError) {
      if (error.code === 'CONFLICT' && app && attempt.kind === 'create') {
        try {
          const need = await app.findCreatedProjectNeed(
            attempt.actorId,
            attempt.slug,
            attempt.requestKey,
          );
          if (need)
            return {
              status: 'current',
              message:
                'This creation was already saved. Compare its current version; your entries are kept.',
              need,
            };
        } catch (readError) {
          if (isFrameworkControlError(readError)) throw readError;
        }
        return {
          status: 'uncertain',
          message:
            'This creation could not be reconciled. Check saved state; your entries and original creation attempt are kept.',
        };
      }
      if (error.code === 'CONFLICT' && app && attempt.kind !== 'create') {
        try {
          const need = await app.getProjectNeed(attempt.slug, attempt.id, attempt.actorId);
          return {
            status: 'current',
            message:
              'Someone changed this need. Compare the saved version, then explicitly adopt its revision or replace your entries.',
            need,
          };
        } catch (readError) {
          if (isFrameworkControlError(readError)) throw readError;
        }
      }
      return {
        status: 'rejected',
        message:
          error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN'
            ? 'This need or destination is unavailable. Public needs require a publicly readable destination. Your entries are kept.'
            : error.message,
      };
    }
    return {
      status: 'uncertain',
      message: checkOnly
        ? 'Saved state could not be checked. Your entries and original attempt are kept.'
        : 'The save could not be confirmed. Check saved state, or explicitly retry the original attempt. Your entries are kept.',
    };
  }
}
export async function callNeedAction(
  action: NeedAction,
  attempt: NeedAttempt,
  checkOnly: boolean,
): Promise<NeedResult> {
  try {
    return await action(attempt, checkOnly);
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    return {
      status: 'uncertain',
      message:
        'The response was lost. Check saved state or retry the original attempt. Your entries are kept.',
    };
  }
}
export async function loadNeedSummaries(
  app: Pick<AppContract, 'getPublicProjectNeedSummaries'>,
  projectIds: string[],
  filters: { needKind?: string; skill?: string },
): Promise<Record<string, PublicProjectNeedSummary>> {
  if (filters.needKind && !needKinds.includes(filters.needKind as ProjectNeedKind))
    throw new Error('Choose a valid need kind.');
  const result: Record<string, PublicProjectNeedSummary> = {};
  const ids = [...new Set(projectIds)];
  for (let index = 0; index < ids.length; index += 100) {
    const summaries = await app.getPublicProjectNeedSummaries({
      projectIds: ids.slice(index, index + 100),
      ...(filters.needKind ? { kind: filters.needKind as ProjectNeedKind } : {}),
      ...(filters.skill ? { skill: filters.skill } : {}),
    });
    for (const summary of summaries) result[summary.projectId] = summary;
  }
  return result;
}
