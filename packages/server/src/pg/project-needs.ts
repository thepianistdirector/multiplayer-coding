import { DomainError } from '@multiplayer/domain';
import { createId } from '../ids.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import {
  parsePublicProjectNeedSummariesQuery,
  needId,
  needPage,
  parseProjectNeedsQuery,
  parsePublishProjectNeed,
  parseSetProjectNeedStatus,
  parseUpdateProjectNeed,
  projectNeedUrl,
  type ParsedNeedsQuery,
  type ProjectNeedContent,
  type ProjectNeedsQuery,
  type ProjectNeedStatus,
  type ProjectNeedView,
  type PublicProjectNeedsQuery,
  type PublicProjectNeedView,
  type PublishProjectNeedInput,
  type SetProjectNeedStatusInput,
  type UpdateProjectNeedInput,
} from '../project-needs.js';

const columns =
  'n.id,n.project_id,n.kind,n.status,n.summary,n.skills,n.destination_kind,n.destination_id,n.revision,n.created_at,n.updated_at';
function mapNeed(row: Record<string, unknown>): ProjectNeedView {
  const kind = row.destination_kind as ProjectNeedContent['destination']['kind'];
  const content: ProjectNeedContent = {
    kind: row.kind as ProjectNeedContent['kind'],
    summary: String(row.summary),
    skills: [...(row.skills as string[])],
    destination: kind === 'PROJECT' ? { kind } : { kind, id: String(row.destination_id) },
  };
  const destinationAvailable = row.destination_available === true;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    content,
    status: row.status as ProjectNeedStatus,
    revision: Number(row.revision),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    destinationAvailable,
    destinationUrl: destinationAvailable
      ? projectNeedUrl(String(row.project_slug), content.destination)
      : null,
  };
}
function needError(error: unknown): never {
  const code = (error as { code?: string })?.code;
  if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
  if (code === '02000') throw new DomainError('NOT_FOUND', 'Project need or destination not found');
  if (code === 'P0002' || code === '23505')
    throw new DomainError('CONFLICT', 'Project need changed. Reload before saving.');
  if (['22023', '22001', '22021', '22P02'].includes(code ?? ''))
    throw new DomainError('INVALID_INPUT', 'Invalid project need');
  throw error;
}
async function write(
  ctx: PgContext,
  actor: string,
  slug: string,
  operation: 'PUBLISH' | 'UPDATE' | 'STATUS',
  id: string,
  requestKey: string | null,
  expected: number | null,
  content: ProjectNeedContent | null,
  status: ProjectNeedStatus | null,
) {
  return withActor(ctx.pool, actor, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actor);
    await requireCapPg(tx, actor, project.id, 'project.configure');
    let result;
    try {
      result = await tx.query<{ result: { need: Record<string, unknown>; created: boolean } }>(
        'SELECT public.write_project_need_guarded($1,$2,$3,$4,$5,$6::jsonb,$7) AS result',
        [
          project.id,
          operation,
          id,
          requestKey,
          expected,
          content === null ? null : JSON.stringify(content),
          status,
        ],
      );
    } catch (error) {
      return needError(error);
    }
    const saved = result.rows[0]!.result;
    const row = saved.need;
    const target = await tx.query(
      'SELECT slug, public.project_need_destination_readable(id,$2,$3,false) AS destination_available FROM public.projects WHERE id=$1',
      [project.id, row.destination_kind, row.destination_id],
    );
    return {
      need: mapNeed({
        ...row,
        project_slug: target.rows[0]?.slug,
        destination_available: target.rows[0]?.destination_available,
      }),
      created: saved.created,
    };
  });
}
export async function publishProjectNeed(
  ctx: PgContext,
  actor: string,
  slug: string,
  input: PublishProjectNeedInput,
) {
  const parsed = parsePublishProjectNeed(input);
  return write(
    ctx,
    actor,
    slug,
    'PUBLISH',
    createId('need'),
    parsed.requestKey,
    null,
    parsed.content,
    null,
  );
}
export async function updateProjectNeed(
  ctx: PgContext,
  actor: string,
  slug: string,
  id: string,
  input: UpdateProjectNeedInput,
) {
  const parsed = parseUpdateProjectNeed(input);
  return (
    await write(
      ctx,
      actor,
      slug,
      'UPDATE',
      needId(id),
      null,
      parsed.expectedRevision,
      parsed.content,
      null,
    )
  ).need;
}
export async function setProjectNeedStatus(
  ctx: PgContext,
  actor: string,
  slug: string,
  id: string,
  input: SetProjectNeedStatusInput,
) {
  const parsed = parseSetProjectNeedStatus(input);
  return (
    await write(
      ctx,
      actor,
      slug,
      'STATUS',
      needId(id),
      null,
      parsed.expectedRevision,
      null,
      parsed.status,
    )
  ).need;
}
async function queryNeeds(
  tx: PoolClient,
  query: ParsedNeedsQuery,
  projectId: string | null,
  publicly: boolean,
) {
  const args: unknown[] = [];
  const bind = (value: unknown) => {
    args.push(value);
    return `$${args.length}`;
  };
  const predicates: string[] = [];
  if (projectId !== null) predicates.push(`n.project_id=${bind(projectId)}`);
  if (query.projectIds !== null)
    predicates.push(`n.project_id=ANY(${bind(query.projectIds)}::text[])`);
  if (query.status !== 'ALL') predicates.push(`n.status=${bind(query.status)}`);
  if (query.kind) predicates.push(`n.kind=${bind(query.kind)}`);
  if (query.skill) predicates.push(`n.skill_keys @> ARRAY[${bind(query.skill)}]::text[]`);
  if (query.after)
    predicates.push(
      `(n.created_at,n.id COLLATE "C") < (${bind(query.after.createdAt)}::bigint,${bind(query.after.id)}::text COLLATE "C")`,
    );
  const readable = `public.project_need_destination_readable(n.project_id,n.destination_kind,n.destination_id,${publicly ? 'true' : 'false'})`;
  if (publicly) predicates.push("p.visibility='PUBLIC' AND p.status<>'DRAFT'", readable);
  else if (query.status === 'OPEN') predicates.push(readable);
  else predicates.push(`(${readable} OR public.can_configure_project_needs(n.project_id))`);
  return tx.query(
    `SELECT ${columns},p.slug AS project_slug,p.name AS project_name,${readable} AS destination_available FROM public.project_needs n JOIN public.projects p ON p.id=n.project_id WHERE ${predicates.join(' AND ')} ORDER BY n.created_at DESC,n.id COLLATE "C" DESC LIMIT ${bind(query.limit + 1)}`,
    args,
  );
}
export async function listProjectNeeds(
  ctx: PgContext,
  slug: string,
  viewer: string | null,
  input: ProjectNeedsQuery = {},
) {
  const query = parseProjectNeedsQuery(input);
  return withActor(ctx.pool, viewer, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewer);
    const readable = await tx.query('SELECT public.can_read_project_content($1) AS allowed', [
      project.id,
    ]);
    if (!readable.rows[0]?.allowed) throw new DomainError('NOT_FOUND', 'Project not found');
    const result = await queryNeeds(tx, query, project.id, false);
    return needPage(result.rows.map(mapNeed), query.limit);
  });
}
export async function listPublicProjectNeeds(ctx: PgContext, input: PublicProjectNeedsQuery = {}) {
  const query = parseProjectNeedsQuery(input, true);
  return withActor(ctx.pool, null, async (tx) => {
    const result = await queryNeeds(tx, query, null, true);
    const rows: PublicProjectNeedView[] = result.rows.map((row) => ({
      ...mapNeed(row),
      projectSlug: String(row.project_slug),
      projectName: String(row.project_name),
    }));
    return needPage(rows, query.limit);
  });
}

export async function getProjectNeed(
  ctx: PgContext,
  slug: string,
  id: string,
  viewer: string | null,
): Promise<ProjectNeedView> {
  needId(id);
  return withActor(ctx.pool, viewer, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewer);
    const result = await tx.query(
      `SELECT ${columns},p.slug AS project_slug,public.project_need_destination_readable(n.project_id,n.destination_kind,n.destination_id,false) AS destination_available FROM public.project_needs n JOIN public.projects p ON p.id=n.project_id WHERE n.project_id=$1 AND n.id=$2`,
      [project.id, id],
    );
    if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Project need not found');
    return mapNeed(result.rows[0]);
  });
}
export async function findCreatedProjectNeed(
  ctx: PgContext,
  actor: string,
  slug: string,
  requestKey: string,
): Promise<ProjectNeedView | null> {
  needId(requestKey);
  if (requestKey.length < 8) throw new DomainError('INVALID_INPUT', 'Invalid request key');
  return withActor(ctx.pool, actor, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actor);
    await requireCapPg(tx, actor, project.id, 'project.configure');
    let row: Record<string, unknown> | null;
    try {
      const result = await tx.query(
        'SELECT public.find_created_project_need_guarded($1,$2) AS need',
        [project.id, requestKey],
      );
      row = result.rows[0]?.need as Record<string, unknown> | null;
    } catch (error) {
      return needError(error);
    }
    if (!row) return null;
    const target = await tx.query(
      'SELECT slug,public.project_need_destination_readable(id,$2,$3,false) AS destination_available FROM public.projects WHERE id=$1',
      [project.id, row.destination_kind, row.destination_id],
    );
    return mapNeed({
      ...row,
      project_slug: target.rows[0]?.slug,
      destination_available: target.rows[0]?.destination_available,
    });
  });
}

export async function getPublicProjectNeedSummaries(
  ctx: PgContext,
  input: import('../project-needs.js').PublicProjectNeedSummariesQuery,
): Promise<import('../project-needs.js').PublicProjectNeedSummary[]> {
  const query = parsePublicProjectNeedSummariesQuery(input);
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query(
      `
      WITH visible AS (
        SELECT ${columns},count(*) OVER (PARTITION BY n.project_id) AS need_count,
          row_number() OVER (PARTITION BY n.project_id ORDER BY n.created_at DESC,n.id COLLATE "C" DESC) AS position
        FROM public.project_needs n JOIN public.projects p ON p.id=n.project_id
        WHERE n.project_id=ANY($1::text[]) AND n.status='OPEN' AND p.visibility='PUBLIC' AND p.status<>'DRAFT'
          AND ($2::text IS NULL OR n.kind=$2) AND ($3::text IS NULL OR n.skill_keys @> ARRAY[$3]::text[])
          AND public.project_need_destination_readable(n.project_id,n.destination_kind,n.destination_id,true)
      )
      SELECT p.id,p.slug,p.name,COALESCE(max(v.need_count),0) AS need_count,
        COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.created_at DESC,v.id COLLATE "C" DESC) FILTER (WHERE v.id IS NOT NULL),'[]'::jsonb) AS sample
      FROM public.projects p LEFT JOIN visible v ON v.project_id=p.id AND v.position<=3
      WHERE p.id=ANY($1::text[]) AND p.visibility='PUBLIC' AND p.status<>'DRAFT'
      GROUP BY p.id,p.slug,p.name ORDER BY array_position($1::text[],p.id)
    `,
      [query.projectIds, query.kind, query.skill],
    );
    return result.rows.map((row) => ({
      projectId: String(row.id),
      projectSlug: String(row.slug),
      projectName: String(row.name),
      openNeedCount: Number(row.need_count),
      sample: (row.sample as Record<string, unknown>[]).map((need) =>
        mapNeed({ ...need, project_slug: row.slug, destination_available: true }),
      ),
    }));
  });
}
