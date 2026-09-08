export const AUTH_REQUEST_BODY_BYTES = 64 * 1024;
export const API_REQUEST_BODY_BYTES = 1024 * 1024;

export class RequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    readonly code: 'INVALID_BODY' | 'BODY_TOO_LARGE',
  ) {
    super(status === 413 ? 'Request body is too large' : 'Request body is invalid');
    this.name = 'RequestBodyError';
  }
}

function assertDeclaredLength(request: Request, limit: number): void {
  const declared = request.headers.get('content-length');
  if (declared === null) return;
  if (!/^\d+$/.test(declared)) throw new RequestBodyError(400, 'INVALID_BODY');
  if (Number(declared) > limit) throw new RequestBodyError(413, 'BODY_TOO_LARGE');
}

/** Reads the decoded request stream and enforces the real byte count, not only Content-Length. */
export async function readBoundedBody(
  request: Request,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('Request body limit must be positive');
  assertDeclaredLength(request, limit);
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RequestBodyError(413, 'BODY_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function decodeUtf8(bytes: Uint8Array, fatal: boolean): string {
  try {
    return new TextDecoder('utf-8', { fatal, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new RequestBodyError(400, 'INVALID_BODY');
  }
}

export async function readBoundedText(request: Request, limit: number): Promise<string> {
  return decodeUtf8(await readBoundedBody(request, limit), false);
}

export async function readBoundedJson(request: Request, limit: number): Promise<unknown> {
  try {
    return JSON.parse(decodeUtf8(await readBoundedBody(request, limit), true)) as unknown;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError(400, 'INVALID_BODY');
  }
}

export async function readBoundedFields(
  request: Request,
  limit = AUTH_REQUEST_BODY_BYTES,
): Promise<Record<string, string>> {
  const bytes = await readBoundedBody(request, limit);
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.toLowerCase().includes('application/json')) {
    let value: unknown;
    try {
      value = JSON.parse(decodeUtf8(bytes, true)) as unknown;
    } catch (error) {
      if (error instanceof RequestBodyError) throw error;
      throw new RequestBodyError(400, 'INVALID_BODY');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new RequestBodyError(400, 'INVALID_BODY');
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, String(item ?? '')]),
    );
  }

  try {
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    const formRequest = new Request(request.url, {
      method: 'POST',
      headers,
      body: bytes,
    });
    const form = await formRequest.formData();
    return Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError(400, 'INVALID_BODY');
  }
}
