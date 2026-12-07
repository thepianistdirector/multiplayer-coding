import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('saveApp', () => {
  let dir: string | null = null;

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.resetModules();
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  async function load() {
    dir = await mkdtemp(path.join(os.tmpdir(), 'mp-save-'));
    vi.stubEnv('DATA_DIR', dir);
    vi.resetModules();
    const server = await import('@multiplayer/server');
    const instance = await import('../lib/app-instance');
    return { server, instance, file: path.join(dir, 'app.json') };
  }

  it('saves a file-backed runtime created by another bundle copy of the server package', async () => {
    const { server, instance, file } = await load();
    const app = new server.MultiplayerApp(server.emptyDatabase());
    app.db.webhookDeliveries.push({ id: 'delivery-from-another-route', source: 'github', receivedAt: 1 });
    // `next dev` compiles @multiplayer/server into each route, so the cached runtime is an instance of
    // another copy of the class. A copy with the same own fields and no shared prototype models that.
    const foreign = { ...app };
    expect(foreign instanceof server.MultiplayerApp).toBe(false);

    await instance.saveApp(foreign as never);

    const saved = JSON.parse(await readFile(file, 'utf8')) as { webhookDeliveries: Array<{ id: string }> };
    expect(saved.webhookDeliveries.map((item) => item.id)).toEqual(['delivery-from-another-route']);
  });

  it('never writes the file for a runtime that is not file-backed', async () => {
    const { instance, file } = await load();
    await instance.saveApp({ db: { webhookDeliveries: [] } } as never);
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
