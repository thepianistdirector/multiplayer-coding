import { currentActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../../lib/not-found';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ projectSlug: string; taskId: string }> },
): Promise<Response> {
  const viewer = await currentActor();
  const app = await getApp();
  const { projectSlug, taskId } = await params;
  try {
    const brief = await app.getTaskWorkBrief(projectSlug, taskId, viewer?.id ?? null);
    return new Response(brief.markdown, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${brief.filename}"`,
        'Content-Type': 'text/markdown; charset=utf-8',
      },
    });
  } catch (error) {
    const collapsed = collapseAuthErrorToResponse(error);
    if (collapsed) return collapsed;
    throw error;
  }
}
