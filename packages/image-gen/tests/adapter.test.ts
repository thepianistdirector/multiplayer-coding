import { describe, expect, it } from 'vitest';
import { createImageGenAdapter } from '../src/index.js';

describe('image gen adapter', () => {
  it('is disabled-safe when no key is present', async () => {
    const adapter = createImageGenAdapter({ IMAGE_GENERATION_ENABLED: 'false' });
    const result = await adapter.generate({
      prompt: 'explore',
      promptFile: 'design/prompts/01-explore.md',
      width: 1440,
      height: 900,
      referenceFiles: [],
    });
    expect(result.enabled).toBe(false);
    expect(result.skippedReason).toMatch(/no API key|false/i);
  });
});
