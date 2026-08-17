import { describe, expect, it } from 'vitest';
import { completePairing, pairingStatus, startPairing } from '../src/pairing.ts';
import { MemoryStore } from '../src/memory.ts';

describe('pairing', () => {
  it('issues a hashed single-use code', async () => {
    const store = new MemoryStore();
    const started = await startPairing(store, {
      ownerId: 'user-1',
      kind: 'PERSONAL',
      clientKey: 'ip-1',
    });
    expect(started.code).toHaveLength(8);
    const record = store.getById(started.pairingId);
    expect(record?.codeHash).toBeTruthy();
    expect(JSON.stringify(record)).not.toContain(started.code);

    const completed = await completePairing(store, {
      code: started.code,
      publicKeyHex: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
      device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
      clientKey: 'ip-1',
    });
    expect(completed.runnerId).toBeTruthy();
    await expect(
      completePairing(store, {
        code: started.code,
        publicKeyHex: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
        device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
        clientKey: 'ip-1',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('expires pairing codes', async () => {
    const store = new MemoryStore();
    const started = await startPairing(store, {
      ownerId: 'user-1',
      kind: 'PERSONAL',
      clientKey: 'ip-2',
      now: 1,
    });
    const status = pairingStatus(store, started.pairingId, 1 + 11 * 60 * 1000);
    expect(status.status).toBe('EXPIRED');
  });
});
