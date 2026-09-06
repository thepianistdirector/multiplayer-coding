import { getApp } from '../../../../../lib/app-instance';
import { handleListStagedProjectMedia, handleStageProjectMedia } from '../../../../../lib/project-media-handlers';
import { readSessionToken } from '../../../../../lib/session';

export const runtime = 'nodejs';
export async function GET() {
  return handleListStagedProjectMedia(await getApp(), await readSessionToken());
}
export async function POST(request: Request) {
  return handleStageProjectMedia(request, await getApp(), await readSessionToken());
}
