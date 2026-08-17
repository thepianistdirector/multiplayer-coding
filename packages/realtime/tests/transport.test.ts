import { describe, expect, it } from 'vitest';
import { createInProcessRealtime } from '../src/index.js';

describe('realtime transport', () => {
  it('fans out chat and presence for a project room', async () => {
    const rt = createInProcessRealtime();
    const seen: string[] = [];
    rt.subscribe('project:neon', (event) => seen.push(event.type));
    rt.join('project:neon', 'alice');
    await rt.publish('project:neon', 'message.created', { body: 'hello' });
    expect(seen).toEqual(['message.created']);
    expect(rt.presence('project:neon')).toEqual(['alice']);
  });
});
