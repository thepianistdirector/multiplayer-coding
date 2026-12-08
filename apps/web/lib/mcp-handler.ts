import { isDomainError } from '@multiplayer/domain';
import type { AppContract, User } from '@multiplayer/server';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from './mcp-tools';
import { mcpAuthChallenge } from './clerk-mcp';

export const TANDUNA_MCP_PROTOCOL_VERSION = '2025-11-25';
export const TANDUNA_MCP_SUPPORTED_VERSIONS = [
  TANDUNA_MCP_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
] as const;

type JsonRpcId = string | number;
type JsonObject = Record<string, unknown>;

export interface TandunaMcpDependencies {
  getApp(): Promise<AppContract>;
  saveApp(app: AppContract): Promise<void>;
  resolveActor(request: Request, app: AppContract): Promise<User | null>;
}

function json(body: JsonObject, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
    },
  });
}

function error(id: JsonRpcId | null, code: number, message: string, status = 200): Response {
  return json({ jsonrpc: '2.0', id, error: { code, message } }, status);
}

function unavailableMethod(request: Request): Response {
  if (!sameOrigin(request)) return error(null, -32600, 'Origin is not accepted', 403);
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}

function unauthorized(request: Request): Response {
  return new Response(null, {
    status: 401,
    headers: {
      'Cache-Control': 'private, no-store',
      'WWW-Authenticate': mcpAuthChallenge(request),
    },
  });
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return origin === null || origin === new URL(request.url).origin;
}

function requestId(value: unknown): JsonRpcId | null {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function protocolHeaderIsSupported(request: Request): boolean {
  const version = request.headers.get('mcp-protocol-version');
  return version === null || (TANDUNA_MCP_SUPPORTED_VERSIONS as readonly string[]).includes(version);
}

export function createTandunaMcpHandlers(dependencies: TandunaMcpDependencies) {
  async function POST(request: Request): Promise<Response> {
    if (!sameOrigin(request)) return error(null, -32600, 'Origin is not accepted', 403);
    if (!protocolHeaderIsSupported(request)) {
      return error(null, -32600, 'Unsupported MCP-Protocol-Version header', 400);
    }

    let app: AppContract;
    let actor: User | null;
    try {
      app = await dependencies.getApp();
      actor = await dependencies.resolveActor(request, app);
    } catch (cause) {
      if (isDomainError(cause) && cause.code === 'CONFLICT') return error(null, -32001, 'This Tanduna account needs attention. Sign in on the Tanduna website to resolve the account link, then reconnect MCP.', 409);
      return error(null, -32603, 'Tanduna MCP is temporarily unavailable. Retry after the service recovers.', 503);
    }
    if (!actor) return unauthorized(request);

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return error(null, -32700, 'Parse error', 400);
    }
    if (!isObject(payload) || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') {
      return error(requestId(isObject(payload) ? payload.id : null), -32600, 'Invalid Request');
    }

    const id = requestId(payload.id);
    const isNotification = payload.id === undefined;
    if (isNotification) return new Response(null, { status: 202 });
    if (id === null) return error(null, -32600, 'Request id must be a string or number');

    if (payload.method === 'initialize') {
      if (
        !isObject(payload.params) ||
        typeof payload.params.protocolVersion !== 'string' ||
        !isObject(payload.params.capabilities) ||
        !isObject(payload.params.clientInfo) ||
        typeof payload.params.clientInfo.name !== 'string' ||
        typeof payload.params.clientInfo.version !== 'string'
      ) {
        return error(id, -32602, 'Invalid initialize parameters');
      }
      const requested = payload.params.protocolVersion;
      const protocolVersion = (TANDUNA_MCP_SUPPORTED_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : TANDUNA_MCP_PROTOCOL_VERSION;
      return json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'tanduna', title: 'Tanduna', version: '0.1.0' },
          instructions: 'Start with tanduna.projects.search, then tanduna.projects.get for projectSlug and channel IDs. Use tanduna.tasks.list with limit:25 and available:true to find work, then tasks.brief before editing or execution. Use channels.read or threads.read before posting; preserve each nonce when retrying. Use needs.list_public to discover contribution opportunities and needs.get before a revisioned change. Read the Inbox for saved mentions and replies. Read tools/list schemas rather than guessing IDs or arguments. Obtain user agreement before mutations. If a write result is unknown, read saved state and reuse its original nonce/requestKey; do not blindly create a duplicate.',
        },
      });
    }

    if (payload.method === 'ping') return json({ jsonrpc: '2.0', id, result: {} });

    if (payload.method === 'tools/list') {
      const params = payload.params === undefined ? {} : payload.params;
      if (!isObject(params) || (params.cursor !== undefined && typeof params.cursor !== 'string')) {
        return error(id, -32602, 'Invalid tools/list parameters');
      }
      if (params.cursor) return error(id, -32602, 'Tanduna tools do not require pagination');
      return json({ jsonrpc: '2.0', id, result: { tools: TANDUNA_MCP_TOOLS } });
    }

    if (payload.method === 'tools/call') {
      if (!isObject(payload.params) || typeof payload.params.name !== 'string') {
        return error(id, -32602, 'Invalid tools/call parameters');
      }
      const result = await callTandunaMcpTool(payload.params.name, payload.params.arguments, {
        app,
        actorId: actor.id,
        saveApp: dependencies.saveApp,
      });
      if (result === null) return error(id, -32602, `Unknown tool: ${payload.params.name}`);
      return json({ jsonrpc: '2.0', id, result });
    }

    return error(id, -32601, `Method not found: ${payload.method}`);
  }

  return { POST, GET: unavailableMethod, DELETE: unavailableMethod };
}
