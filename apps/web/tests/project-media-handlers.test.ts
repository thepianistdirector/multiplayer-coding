import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { handleDeleteStagedProjectMedia, handleListProjectMedia, handleListStagedProjectMedia, handleReadProjectMedia, handleStageProjectMedia, handleUpdateProjectMedia } from '../lib/project-media-handlers';

const origin = 'https://tanduna.test';
const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const metadata = { id: 'pim_one', projectId: null, contentType: 'image/png', byteSize: image.length, altText: 'A planned workspace', caption: '', isReference: true, position: null, createdAt: 1, expiresAt: 2 };
function setup() {
  const methods = {
    sessionUser: vi.fn().mockResolvedValue({ id: 'owner' }),
    createStagedProjectMedia: vi.fn().mockResolvedValue(metadata),
    listStagedProjectMedia: vi.fn().mockResolvedValue([metadata]),
    readProjectMedia: vi.fn().mockResolvedValue({ media: metadata, bytes: image }),
    deleteStagedProjectMedia: vi.fn().mockResolvedValue(undefined),
    listProjectMedia: vi.fn().mockResolvedValue([metadata]),
    updateProjectMedia: vi.fn().mockResolvedValue([metadata]),
  };
  return { methods, app: methods as unknown as AppContract, save: vi.fn().mockResolvedValue(undefined) };
}
function upload(options: { duplicate?: boolean; requestOrigin?: string; mime?: string } = {}) {
  const body = new FormData();
  body.append('image', new File([image], 'reference.png', { type: options.mime ?? 'image/png' }));
  if (options.duplicate) body.append('image', new File([image], 'second.png', { type: 'image/png' }));
  body.append('uploadKey', '019ef093-d345-7a68-83ae-e6604c50f9be');
  body.append('altText', metadata.altText);
  body.append('isReference', 'true');
  return new Request(`${origin}/api/v1/project-media/staged`, { method: 'POST', headers: { origin: options.requestOrigin ?? origin }, body });
}
function selection(body: unknown) {
  return new Request(`${origin}/api/v1/projects/example/images`, { method: 'PUT', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

describe('project media HTTP boundaries', () => {
  it('requires an actor before accepting uploaded bytes', async () => {
    const { app, methods, save } = setup(); methods.sessionUser.mockResolvedValue(null);
    expect((await handleStageProjectMedia(upload(), app, null)).status).toBe(401);
    expect(methods.createStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('rejects a cross-origin upload before calling storage', async () => {
    const { app, methods, save } = setup();
    expect((await handleStageProjectMedia(upload({ requestOrigin: 'https://other.test' }), app, 'session')).status).toBe(403);
    expect(methods.createStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('rejects two files in one bounded upload', async () => {
    const { app, methods, save } = setup();
    expect((await handleStageProjectMedia(upload({ duplicate: true }), app, 'session')).status).toBe(400);
    expect(methods.createStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('enforces actual streamed bytes even when content-length lies', async () => {
    const { app, methods, save } = setup();
    const request = new Request(`${origin}/api/v1/project-media/staged`, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=test', 'content-length': '1' }, body: new Uint8Array(3 * 1024 * 1024 + 32769) });
    expect((await handleStageProjectMedia(request, app, 'session')).status).toBe(413);
    expect(methods.createStagedProjectMedia).not.toHaveBeenCalled();
  });
  it.each([2 * 1024 * 1024 + 1, 3 * 1024 * 1024])('accepts an image of %i bytes through the multipart boundary without changing its bytes', async (size) => {
    const { app, methods } = setup();
    const bytes = new Uint8Array(size); bytes.set(image);
    const body = new FormData(); body.append('image', new File([bytes], 'large.png', { type: 'image/png' })); body.append('uploadKey', 'large-image-request');
    const response = await handleStageProjectMedia(new Request(`${origin}/api/v1/project-media/staged`, { method: 'POST', headers: { origin }, body }), app, 'session');
    expect(response.status).toBe(201);
    expect(Buffer.from(methods.createStagedProjectMedia.mock.calls[0]?.[1].bytes).equals(Buffer.from(bytes))).toBe(true);
  });
  it('rejects a file one byte above 3 MiB before storage even within the multipart envelope', async () => {
    const { app, methods } = setup(); const body = new FormData();
    body.append('image', new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'too-large.png', { type: 'image/png' }));
    const response = await handleStageProjectMedia(new Request(`${origin}/api/v1/project-media/staged`, { method: 'POST', headers: { origin }, body }), app, 'session');
    expect(response.status).toBe(413); expect(methods.createStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('passes exact bytes, metadata and stable retry key to authoritative storage', async () => {
    const { app, methods, save } = setup();
    const response = await handleStageProjectMedia(upload(), app, 'session');
    expect(response.status).toBe(201);
    expect(methods.createStagedProjectMedia).toHaveBeenCalledWith('owner', { bytes: image, contentType: 'image/png', uploadKey: '019ef093-d345-7a68-83ae-e6604c50f9be', altText: metadata.altText, caption: '', isReference: true });
    expect(save).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ media: metadata });
  });
  it('does not report saved success after persistence failure and permits scoped recovery reads', async () => {
    const { app, methods, save } = setup(); methods.createStagedProjectMedia.mockRejectedValue(new Error('disk unavailable'));
    const response = await handleStageProjectMedia(upload(), app, 'session');
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('disk unavailable');
    expect((await handleListStagedProjectMedia(app, 'session')).status).toBe(200);
    expect(methods.listStagedProjectMedia).toHaveBeenCalledWith('owner');
  });
  it('requires authentication for staged recovery', async () => {
    const { app, methods } = setup(); methods.sessionUser.mockResolvedValue(null);
    expect((await handleListStagedProjectMedia(app, null)).status).toBe(401);
    expect(methods.listStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('uses scoped reads and non-sniffable, non-shared-cache responses for image bytes', async () => {
    const { app, methods } = setup(); methods.sessionUser.mockResolvedValue(null);
    const response = await handleReadProjectMedia(app, 'pim_one', null);
    expect(methods.readProjectMedia).toHaveBeenCalledWith('pim_one', null);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(image);
  });
  it('makes private, unauthorized and missing image responses indistinguishable', async () => {
    const { app, methods } = setup();
    methods.readProjectMedia.mockResolvedValue(null);
    const missing = await handleReadProjectMedia(app, 'missing', null);
    methods.readProjectMedia.mockRejectedValue(new DomainError('FORBIDDEN', 'Private project name'));
    const denied = await handleReadProjectMedia(app, 'private', null);
    expect([missing.status, denied.status]).toEqual([404, 404]);
    expect(await denied.json()).toEqual(await missing.json());
  });
  it('protects staged deletion with origin and actor checks', async () => {
    const { app, methods, save } = setup();
    const request = new Request(`${origin}/api/v1/project-media/pim_one`, { method: 'DELETE', headers: { origin: 'https://other.test' } });
    expect((await handleDeleteStagedProjectMedia(request, app, 'pim_one', 'session')).status).toBe(403);
    expect(methods.deleteStagedProjectMedia).not.toHaveBeenCalled();
  });
  it('preserves the exact previous gallery snapshot and surfaces stale saves', async () => {
    const { app, methods, save } = setup();
    const before = [{ id: 'pim_one', altText: 'Before', caption: '', isReference: false }];
    const after = [{ id: 'pim_one', altText: 'After', caption: 'A reference', isReference: true }];
    methods.updateProjectMedia.mockRejectedValue(new DomainError('CONFLICT', 'Images changed. Reload saved images.'));
    expect((await handleUpdateProjectMedia(selection({ expected: before, images: after }), app, 'example', 'session')).status).toBe(409);
    expect(methods.updateProjectMedia).toHaveBeenCalledWith('owner', 'example', { expected: before, images: after });
    expect(save).not.toHaveBeenCalled();
  });
  it('rejects unsupported gallery request keys before mutation', async () => {
    const { app, methods, save } = setup();
    expect((await handleUpdateProjectMedia(selection({ expected: [], images: [], ownerUserId: 'another' }), app, 'example', 'session')).status).toBe(400);
    expect(methods.updateProjectMedia).not.toHaveBeenCalled();
  });
  it('lists only the server-authorized gallery and never mutates on GET', async () => {
    const { app, methods } = setup(); methods.sessionUser.mockResolvedValue(null);
    expect((await handleListProjectMedia(app, 'example', null)).status).toBe(200);
    expect(methods.listProjectMedia).toHaveBeenCalledWith('example', null);
    expect(methods.updateProjectMedia).not.toHaveBeenCalled();
  });
  it('accepts maximum metadata for six current and proposed images, while bounding oversized requests', async () => {
    const { app, methods } = setup();
    const expected = Array.from({ length: 6 }, (_, i) => ({ id: 'pmed_' + i, altText: '\u0001'.repeat(300), caption: '\u0001'.repeat(500), isReference: false }));
    const images = expected.map((row) => ({ ...row, isReference: true }));
    const data = { expected, images };
    expect(new TextEncoder().encode(JSON.stringify(data)).byteLength).toBeGreaterThan(32 * 1024);
    expect((await handleUpdateProjectMedia(selection(data), app, 'example', 'session')).status).toBe(200);
    expect(methods.updateProjectMedia).toHaveBeenCalledWith('owner', 'example', data);
    methods.updateProjectMedia.mockClear();
    expect((await handleUpdateProjectMedia(selection({ expected: [], images: [], padding: 'x'.repeat(64 * 1024) }), app, 'example', 'session')).status).toBe(413);
    expect(methods.updateProjectMedia).not.toHaveBeenCalled();
  });

});
