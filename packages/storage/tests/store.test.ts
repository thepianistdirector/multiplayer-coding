import { describe, expect, it } from 'vitest';
import { createMemoryObjectStore } from '../src/index.js';

describe('object store', () => {
  it('puts, gets, and signs a URL', async () => {
    const store = createMemoryObjectStore();
    const bytes = new TextEncoder().encode('run-log');
    await store.put('runs/r1/log.txt', bytes, 'text/plain');
    const got = await store.get('runs/r1/log.txt');
    expect(got?.contentType).toBe('text/plain');
    expect(new TextDecoder().decode(got?.bytes)).toBe('run-log');
    expect(await store.signedUrl('runs/r1/log.txt', 60)).toContain('memory://runs/r1/log.txt');
  });
});
