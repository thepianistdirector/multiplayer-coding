import { isDomainError } from '@multiplayer/domain';
import type { AppContract, ProjectMediaSelection } from '@multiplayer/server';
import { assertSameOrigin, OriginError } from './origin';

const FILE_LIMIT = 3 * 1024 * 1024;
const MULTIPART_LIMIT = FILE_LIMIT + 32 * 1024;
// Six current and six proposed selections can contain up to 57.6 KiB of escaped metadata.
const JSON_LIMIT = 64 * 1024;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function errorResponse(error: unknown): Response {
  if (error instanceof OriginError) return Response.json({ error: { code: 'INVALID_ORIGIN', message: 'Invalid origin' } }, { status: 403, headers: PRIVATE_HEADERS });
  if (error instanceof RequestError) return Response.json({ error: { code: 'INVALID_INPUT', message: error.message } }, { status: error.status, headers: PRIVATE_HEADERS });
  if (isDomainError(error)) {
    const hidden = ['FORBIDDEN', 'NOT_FOUND', 'PRIVATE_PROJECT'].includes(error.code);
    const status = hidden ? 404 : error.code === 'UNAUTHORIZED' ? 401 : error.code === 'CONFLICT' ? 409 : 400;
    return Response.json({ error: { code: hidden ? 'NOT_FOUND' : error.code, message: hidden ? 'Not found' : error.message } }, { status, headers: PRIVATE_HEADERS });
  }
  return Response.json({ error: { code: 'UNAVAILABLE', message: 'The image operation did not complete. Reload saved images before retrying.' } }, { status: 503, headers: PRIVATE_HEADERS });
}

async function actor(app: AppContract, token: string | null): Promise<string> {
  const user = await app.sessionUser(token);
  if (!user) throw new RequestError(401, 'Sign in required');
  return user.id;
}

/** Enforce the actual streamed size as well as the optional declared length. */
async function boundedBody(request: Request, limit: number, message = 'The request is too large.'): Promise<Uint8Array<ArrayBuffer>> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new RequestError(413, message);
  if (!request.body) throw new RequestError(400, 'Request body is required');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new RequestError(413, message);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new RequestError(415, 'Send JSON for an image selection.');
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(await boundedBody(request, JSON_LIMIT))); }
  catch (error) { if (error instanceof RequestError) throw error; throw new RequestError(400, 'Invalid JSON body'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Invalid image selection');
  return body as Record<string, unknown>;
}

export async function handleStageProjectMedia(request: Request, app: AppContract, token: string | null): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actorId = await actor(app, token);
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data;')) throw new RequestError(415, 'Choose an image file to upload.');
    let data: FormData;
    try { data = await new Response(await boundedBody(request, MULTIPART_LIMIT, 'The upload is too large. Choose an image up to 3 MiB.'), { headers: { 'Content-Type': contentType } }).formData(); }
    catch (error) { if (error instanceof RequestError) throw error; throw new RequestError(400, 'The image upload could not be read.'); }
    const allowed = new Set(['image', 'altText', 'caption', 'isReference', 'uploadKey']);
    for (const key of data.keys()) if (!allowed.has(key) || data.getAll(key).length !== 1) throw new RequestError(400, 'Upload one image at a time.');
    const file = data.get('image');
    if (!(file instanceof File) || file.size === 0) throw new RequestError(400, 'Choose a nonempty image file.');
    if (file.size > FILE_LIMIT) throw new RequestError(413, 'Choose an image up to 3 MiB.');
    const text = (name: string): string => { const value = data.get(name); if (value === null) return ''; if (typeof value !== 'string') throw new RequestError(400, `Invalid ${name}`); return value; };
    const reference = text('isReference');
    if (reference !== '' && reference !== 'true' && reference !== 'false') throw new RequestError(400, 'Invalid reference-image choice');
    const media = await app.createStagedProjectMedia(actorId, { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type, uploadKey: text('uploadKey'), altText: text('altText'), caption: text('caption'), isReference: reference === 'true' });
    return Response.json({ media }, { status: 201, headers: PRIVATE_HEADERS });
  } catch (error) { return errorResponse(error); }
}

export async function handleListStagedProjectMedia(app: AppContract, token: string | null): Promise<Response> {
  try { return Response.json({ images: await app.listStagedProjectMedia(await actor(app, token)) }, { headers: PRIVATE_HEADERS }); }
  catch (error) { return errorResponse(error); }
}

export async function handleReadProjectMedia(app: AppContract, mediaId: string, token: string | null): Promise<Response> {
  try {
    const user = await app.sessionUser(token);
    const result = await app.readProjectMedia(mediaId, user?.id ?? null);
    if (!result) return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404, headers: PRIVATE_HEADERS });
    return new Response(new Uint8Array(result.bytes), { headers: { ...PRIVATE_HEADERS, 'Content-Type': result.media.contentType, 'Content-Length': String(result.bytes.byteLength), 'Content-Disposition': 'inline' } });
  } catch (error) { return errorResponse(error); }
}

export async function handleDeleteStagedProjectMedia(request: Request, app: AppContract, mediaId: string, token: string | null): Promise<Response> {
  try {
    assertSameOrigin(request);
    await app.deleteStagedProjectMedia(await actor(app, token), mediaId);
    return new Response(null, { status: 204, headers: PRIVATE_HEADERS });
  } catch (error) { return errorResponse(error); }
}

export async function handleListProjectMedia(app: AppContract, slug: string, token: string | null): Promise<Response> {
  try {
    const user = await app.sessionUser(token);
    return Response.json({ images: await app.listProjectMedia(slug, user?.id ?? null) }, { headers: PRIVATE_HEADERS });
  } catch (error) { return errorResponse(error); }
}

export async function handleUpdateProjectMedia(request: Request, app: AppContract, slug: string, token: string | null): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actorId = await actor(app, token);
    const body = await jsonBody(request);
    if (Object.keys(body).some(key => key !== 'expected' && key !== 'images') || !Array.isArray(body.expected) || !Array.isArray(body.images)) throw new RequestError(400, 'Send the saved and proposed image selections.');
    // The server method validates every field, capability and prior selection.
    const images = await app.updateProjectMedia(actorId, slug, { expected: body.expected as ProjectMediaSelection[], images: body.images as ProjectMediaSelection[] });
    return Response.json({ images }, { headers: PRIVATE_HEADERS });
  } catch (error) { return errorResponse(error); }
}
