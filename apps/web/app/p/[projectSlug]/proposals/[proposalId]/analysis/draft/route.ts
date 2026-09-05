import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../../lib/actor';
import { getApp } from '../../../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../../../lib/not-found';
import { requestPollAnalysisDraft } from '../../../../../../../lib/poll-analysis-draft';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ projectSlug: string; proposalId: string }> },
): Promise<Response> {
  const user = await requireActor();
  const app = await getApp();
  const { projectSlug, proposalId } = await params;

  try {
    const result = await requestPollAnalysisDraft({
      app,
      projectSlug,
      proposalId,
      viewerId: user.id,
      signal: request.signal,
    });
    return Response.json(result);
  } catch (error) {
    const collapsed = collapseAuthErrorToResponse(error);
    if (collapsed) return collapsed;
    if (isDomainError(error)) {
      return Response.json(
        { error: { code: error.code, message: error.message } },
        { status: error.code === 'INVALID_STATE' ? 409 : 400 },
      );
    }
    throw error;
  }
}
