import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import {
  EDGE_REQUEST_BODY_BYTES,
  readBoundedJsonObject,
} from '../src/request-body.ts';
import { platformHeaders, testCtx } from './helpers.ts';

function streamRequest(
  url: string,
  bytes: Uint8Array,
  headers: HeadersInit = {},
): Request {
  let offset = 0;
  return new Request(url, {
    method: 'POST',
    headers,
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset === bytes.byteLength) {
          controller.close();
          return;
        }
        const end = Math.min(offset + 4096, bytes.byteLength);
        controller.enqueue(bytes.slice(offset, end));
        offset = end;
      },
    }),
    duplex: 'half',
  } as RequestInit);
}

describe('edge JSON request boundaries', () => {
  it('enforces actual streamed bytes when Content-Length lies', async () => {
    const request = streamRequest(
      'http://edge/v1/leases',
      new Uint8Array(EDGE_REQUEST_BODY_BYTES + 1),
      { 'content-length': '1' },
    );
    await expect(readBoundedJsonObject(request)).rejects.toMatchObject({
      status: 413,
      code: 'BODY_TOO_LARGE',
    });
  });

  it('maps malformed authenticated JSON to 400 without mutating pairing state', async () => {
    const ctx = testCtx();
    const response = await handleApi(
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: platformHeaders(),
        body: '{',
      }),
      ctx,
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'INVALID_INPUT' });
    expect(ctx.store.pairings.size).toBe(0);
  });

  it('authenticates before reading an oversized protected body', async () => {
    const ctx = testCtx();
    const response = await handleApi(
      streamRequest(
        'http://edge/v1/pair/start',
        new Uint8Array(EDGE_REQUEST_BODY_BYTES + 1),
        { 'content-length': '1' },
      ),
      ctx,
    );
    expect(response.status).toBe(401);
    expect(ctx.store.pairings.size).toBe(0);
  });
});
