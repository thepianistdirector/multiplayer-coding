import { resolvePublicMcpConfig } from '../../../../lib/mcp-public-config';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const config = resolvePublicMcpConfig(request.url);
  if (!config) {
    return Response.json(
      { error: { code: 'NOT_AVAILABLE', message: 'Tanduna MCP login is not configured.' } },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return Response.json(config, { headers: { 'Cache-Control': 'no-store' } });
}
