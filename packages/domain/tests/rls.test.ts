import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rlsProjectSelect } from '../src/rls.js';

const here = path.dirname(fileURLToPath(import.meta.url));

describe('RLS project select', () => {
  it('hides UNLISTED and PRIVATE from anonymous callers', () => {
    expect(
      rlsProjectSelect({ visibility: 'PUBLIC', status: 'ACTIVE', isOwner: false, isMember: false }),
    ).toBe(true);
    expect(
      rlsProjectSelect({ visibility: 'UNLISTED', status: 'ACTIVE', isOwner: false, isMember: false }),
    ).toBe(false);
    expect(
      rlsProjectSelect({ visibility: 'PRIVATE', status: 'ACTIVE', isOwner: false, isMember: false }),
    ).toBe(false);
    expect(
      rlsProjectSelect({ visibility: 'UNLISTED', status: 'ACTIVE', isOwner: false, isMember: true }),
    ).toBe(true);
  });

  it('migration policy matches canEnumerateInSearch, not visibility <> PRIVATE', () => {
    const sql = readFileSync(path.resolve(here, '../../../supabase/migrations/0001_init.sql'), 'utf8');
    const live = sql.replace(/--.*$/gm, '');
    expect(live).not.toMatch(/visibility\s*<>\s*'PRIVATE'/);
    expect(live).toMatch(/visibility = 'PUBLIC'/);
    expect(live).toMatch(/status <> 'DRAFT'/);
    expect(live).toMatch(/create policy projects_select/i);
  });
});
