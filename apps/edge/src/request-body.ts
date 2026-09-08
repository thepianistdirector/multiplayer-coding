export const EDGE_REQUEST_BODY_BYTES = 1024 * 1024;

export class EdgeRequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    readonly code: 'INVALID_INPUT' | 'BODY_TOO_LARGE',
  ) {
    super(status === 413 ? 'request body is too large' : 'invalid request body');
    this.name = 'EdgeRequestBodyError';
  }
}

async function readBody(request: Request): Promise<Uint8Array> {
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new EdgeRequestBodyError(400, 'INVALID_INPUT');
    if (Number(declared) > EDGE_REQUEST_BODY_BYTES) {
      throw new EdgeRequestBodyError(413, 'BODY_TOO_LARGE');
    }
  }
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > EDGE_REQUEST_BODY_BYTES) {
        await reader.cancel();
        throw new EdgeRequestBodyError(413, 'BODY_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedJsonObject(
  request: Request,
  allowEmpty = false,
): Promise<Record<string, unknown> | null> {
  const bytes = await readBody(request);
  if (bytes.byteLength === 0 && allowEmpty) return null;

  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes),
    ) as unknown;
  } catch {
    throw new EdgeRequestBodyError(400, 'INVALID_INPUT');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new EdgeRequestBodyError(400, 'INVALID_INPUT');
  }
  return value as Record<string, unknown>;
}
