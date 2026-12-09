import { beforeEach } from 'vitest';
import { clearPublicReadCache } from '../lib/public-read-cache';

// Public reads are cached per isolate (lib/public-read-cache.ts); each test starts with none.
beforeEach(() => {
  clearPublicReadCache();
});
