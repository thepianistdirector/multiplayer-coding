import { DomainError } from '@multiplayer/domain';
import { createId } from '../ids.js';
import {
  PROJECT_MEDIA_LIMITS,
  assertUploadKey,
  validateProjectMediaMetadata,
  parseProjectMediaSelections,
  validateProjectImageBytes,
  type CreateStagedProjectMediaInput,
  type ProjectMedia,
  type ProjectMediaContentType,
  type ProjectMediaSelection,
  type StagedProjectMedia,
  type UpdateProjectMediaInput,
} from '../project-media.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { withActor, type PgContext, type PoolClient } from './client.js';

type MediaRow = Record<string, unknown>;

function epoch(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error('Invalid project media timestamp');
  return parsed;
}

export function mediaRow(row: MediaRow): ProjectMedia {
  const contentType = String(row.content_type);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    throw new Error('Invalid stored project media content type');
  }
  return {
    id: String(row.id),
    projectId: row.project_id == null ? null : String(row.project_id),
    contentType: contentType as ProjectMediaContentType,
    byteSize: Number(row.byte_size),
    altText: String(row.alt_text),
    caption: String(row.caption),
    isReference: Boolean(row.is_reference),
    position: row.position == null ? null : Number(row.position),
    createdAt: epoch(row.created_at)!,
    expiresAt: epoch(row.expires_at),
  };
}

function stagedMediaRow(row: MediaRow): StagedProjectMedia {
  return { ...mediaRow(row), uploadKey: String(row.upload_key) };
}

function mapDatabaseError(error: unknown): never {
  const code = (error as { code?: unknown }).code;
  if (code === 'P0002') throw new DomainError('CONFLICT', 'Project media changed. Reload it before saving.');
  if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
  if (code === 'P0001') throw new DomainError('NOT_FOUND', 'Project media not found');
  if (code === '22023' || code === '22001' || code === '22021' || code === '23514') {
    throw new DomainError('INVALID_INPUT', 'Invalid project media');
  }
  if (code === '23503') throw new DomainError('NOT_FOUND', 'Project media not found');
  if (code === '23505') throw new DomainError('CONFLICT', 'Project media changed. Reload it before saving.');
  throw error;
}

export async function createStagedProjectMedia(
  ctx: PgContext,
  actorId: string,
  input: CreateStagedProjectMediaInput,
): Promise<StagedProjectMedia> {
  assertUploadKey(input.uploadKey);
  const { altText, caption, isReference } = validateProjectMediaMetadata(input);
  const contentType = validateProjectImageBytes(input.bytes, input.contentType);
  const bytes = Buffer.from(input.bytes);
  try {
    return await withActor(ctx.pool, actorId, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('project-media-stage:' || $1, 0))", [actorId]);
      const actor = await tx.query('SELECT id FROM users WHERE id = $1', [actorId]);
      if (!actor.rows[0]) throw new DomainError('NOT_FOUND', 'Project media not found');
      const at = Date.now();
      const duplicate = await tx.query(
        `SELECT * FROM project_media WHERE owner_user_id = $1 AND upload_key = $2`,
        [actorId, input.uploadKey],
      );
      if (duplicate.rows[0]) {
        const row = duplicate.rows[0] as MediaRow;
        if (row.project_id != null || Number(row.expires_at) <= at) {
          throw new DomainError('NOT_FOUND', 'Project media not found');
        }
        if (String(row.content_type) !== contentType || !Buffer.from(row.bytes as Uint8Array).equals(bytes)) {
          throw new DomainError('CONFLICT', 'Upload key already identifies different image content');
        }
        return stagedMediaRow(row);
      }
      const usage = await tx.query<{ image_count: string; byte_count: string; total_byte_count: string }>(
        'SELECT * FROM public.prepare_project_media_upload_guarded()',
      );
      if (
        Number(usage.rows[0]!.image_count) >= PROJECT_MEDIA_LIMITS.stagedImagesPerActor ||
        Number(usage.rows[0]!.byte_count) + bytes.byteLength > PROJECT_MEDIA_LIMITS.stagedBytesPerActor
      ) {
        throw new DomainError('QUOTA_EXCEEDED', 'Staged media is full. Remove an existing upload or use a smaller image.');
      }
      if (Number(usage.rows[0]!.total_byte_count) + bytes.byteLength > PROJECT_MEDIA_LIMITS.totalBytesPerActor) {
        throw new DomainError('QUOTA_EXCEEDED', 'Project media storage is full. Remove existing images or use a smaller image.');
      }
      const result = await tx.query(
        `INSERT INTO project_media (
           id, owner_user_id, upload_key, project_id, content_type, bytes, byte_size,
           alt_text, caption, is_reference, position, created_at, expires_at, attached_at
         ) VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,NULL,$10,$11,NULL)
         RETURNING *`,
        [
          createId('pmed'), actorId, input.uploadKey, contentType, bytes, bytes.byteLength,
          altText, caption, isReference, at,
          at + PROJECT_MEDIA_LIMITS.stagedTtlMs,
        ],
      );
      return stagedMediaRow(result.rows[0] as MediaRow);
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    return mapDatabaseError(error);
  }
}

export async function listStagedProjectMedia(ctx: PgContext, actorId: string): Promise<StagedProjectMedia[]> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM project_media
       WHERE owner_user_id = $1 AND project_id IS NULL AND expires_at > $2
       ORDER BY created_at, id`,
      [actorId, Date.now()],
    );
    return (result.rows as MediaRow[]).map(stagedMediaRow);
  });
}

export async function listProjectMedia(
  ctx: PgContext,
  slug: string,
  viewerId: string | null,
): Promise<ProjectMedia[]> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const result = await tx.query(
      // Galleries and discovery need metadata only. Fetch bytes only in the scoped image endpoint.
      `SELECT id, project_id, content_type, byte_size, alt_text, caption,
              is_reference, position, created_at, expires_at
       FROM project_media WHERE project_id = $1 ORDER BY position, id`,
      [project.id],
    );
    return (result.rows as MediaRow[]).map(mediaRow);
  });
}

export async function readProjectMedia(
  ctx: PgContext,
  id: string,
  viewerId: string | null,
): Promise<{ media: ProjectMedia; bytes: Uint8Array } | null> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const result = await tx.query('SELECT * FROM project_media WHERE id = $1', [id]);
    const row = result.rows[0] as MediaRow | undefined;
    if (!row) return null;
    return { media: mediaRow(row), bytes: Uint8Array.from(row.bytes as Uint8Array) };
  });
}

export async function deleteStagedProjectMedia(ctx: PgContext, actorId: string, id: string): Promise<void> {
  try {
    await withActor(ctx.pool, actorId, async (tx) => {
      const result = await tx.query<{ deleted: boolean }>(
        'SELECT public.delete_staged_project_media_guarded($1) AS deleted',
        [id],
      );
      if (result.rows[0]?.deleted !== true) throw new DomainError('NOT_FOUND', 'Project media not found');
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    mapDatabaseError(error);
  }
}

export async function updateStagedProjectMediaDetails(
  ctx: PgContext,
  actorId: string,
  selectionsInput: ProjectMediaSelection[],
): Promise<StagedProjectMedia[]> {
  const selections = parseProjectMediaSelections(selectionsInput, false);
  try {
    return await withActor(ctx.pool, actorId, async (tx) => {
      const result = await tx.query(
        'SELECT * FROM public.update_staged_project_media_details_guarded($1::jsonb)',
        [JSON.stringify(selections)],
      );
      const byId = new Map((result.rows as MediaRow[]).map((row) => [String(row.id), stagedMediaRow(row)]));
      return selections.map((item) => byId.get(item.id)!);
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    return mapDatabaseError(error);
  }
}

export async function updateProjectMedia(
  ctx: PgContext,
  actorId: string,
  slug: string,
  input: UpdateProjectMediaInput,
): Promise<ProjectMedia[]> {
  const expected = parseProjectMediaSelections(input.expected, true);
  const images = parseProjectMediaSelections(input.images, true);
  if (images.length > PROJECT_MEDIA_LIMITS.selectedImages) {
    throw new DomainError('INVALID_INPUT', 'A project can have at most 6 images');
  }
  try {
    return await withActor(ctx.pool, actorId, async (tx) => {
      const project = await loadVisibleProjectBySlug(tx, slug, actorId);
      await requireCapPg(tx, actorId, project.id, 'project.configure');
      const result = await tx.query(
        'SELECT * FROM public.update_project_media_guarded($1, $2::jsonb, $3::jsonb)',
        [project.id, JSON.stringify(expected), JSON.stringify(images)],
      );
      return (result.rows as MediaRow[]).map(mediaRow);
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    return mapDatabaseError(error);
  }
}

/** Called by repository-first creation while its app_service transaction is still open. */
export async function attachProjectMedia(
  tx: PoolClient,
  actorId: string,
  projectId: string,
  ids: string[],
): Promise<void> {
  if (!Array.isArray(ids) || ids.length > PROJECT_MEDIA_LIMITS.selectedImages || new Set(ids).size !== ids.length) {
    throw new DomainError('INVALID_INPUT', 'Project media selection is invalid');
  }
  const actor = await tx.query<{ actor_id: string | null }>('SELECT public.current_app_user() AS actor_id');
  if (actor.rows[0]?.actor_id !== actorId) throw new DomainError('FORBIDDEN', 'Project media actor mismatch');
  try {
    await tx.query('SELECT public.attach_project_media_guarded($1, $2::text[])', [projectId, ids]);
  } catch (error) {
    mapDatabaseError(error);
  }
}
