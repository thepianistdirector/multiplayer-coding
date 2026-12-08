import { protectedResourceMetadata } from '../../../../../lib/clerk-mcp';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return protectedResourceMetadata(request);
}
