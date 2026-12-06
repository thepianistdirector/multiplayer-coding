import { getApp } from '../../../../../lib/app-instance';
import { handleDeleteStagedProjectMedia, handleReadProjectMedia } from '../../../../../lib/project-media-handlers';
import { readSessionToken } from '../../../../../lib/session';

export const runtime = 'nodejs';
type Context = { params: Promise<{ mediaId: string }> };
export async function GET(_request: Request, context: Context) {
  const { mediaId } = await context.params;
  return handleReadProjectMedia(await getApp(), mediaId, await readSessionToken());
}
export async function DELETE(request: Request, context: Context) {
  const { mediaId } = await context.params;
  return handleDeleteStagedProjectMedia(request, await getApp(), mediaId, await readSessionToken());
}
