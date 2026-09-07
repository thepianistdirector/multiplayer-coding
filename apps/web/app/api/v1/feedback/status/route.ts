import { getApp } from '../../../../../lib/app-instance';
import { handleFeedback } from '../../../../../lib/feedback-handlers';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  return handleFeedback(request, getApp, 'status');
}
