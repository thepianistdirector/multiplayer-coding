import { describe, expect, it, vi } from 'vitest';

import {
  addId,
  classifyProfileError,
  controlId,
  diffProfile,
  fieldId,
  fromPublicProfile,
  linkUrlProblem,
  mergeReloadedProfile,
  moveRow,
  newRowId,
  readProfileSubmission,
  removeRow,
  runProfileSave,
  safeLinkHref,
  validateProfileForm,
  type ProfileFormValues,
  type ProfileLimits,
} from '../lib/profile-form';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

// Same numbers as the server's PROFILE_DETAILS_LIMITS; the page passes the real constant.
const LIMITS: ProfileLimits = { displayName: 100, bio: 4000, skills: 30, links: 20, id: 80, skillName: 80, linkLabel: 120, url: 2048 };

const saved = (): ProfileFormValues => ({
  displayName: 'Ada',
  bio: 'Line one\n\n  indented two',
  skills: [{ id: 's1', name: 'Rust' }, { id: 's2', name: 'SQL' }],
  links: [{ id: 'l1', label: 'Site', url: 'https://example.com/' }],
});

function form(draft: ProfileFormValues, baseline: ProfileFormValues, overrides: Record<string, string> = {}): FormData {
  const data = new FormData();
  data.set('displayName', draft.displayName);
  data.set('bio', draft.bio);
  data.set('skills', JSON.stringify(draft.skills));
  data.set('links', JSON.stringify(draft.links));
  data.set('baseline', JSON.stringify(baseline));
  for (const [key, value] of Object.entries(overrides)) data.set(key, value);
  return data;
}

describe('profile submission', () => {
  it('reads the draft and baseline exactly, folding only CRLF line endings in the bio', () => {
    const base = saved();
    const result = readProfileSubmission(form({ ...base, bio: 'a\r\nb\rc\n  d' }, base));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.bio).toBe('a\nb\nc\n  d');
    expect(result.draft.skills).toEqual(base.skills);
    expect(result.baseline).toEqual(base);
  });

  it('refuses a malformed baseline or row list instead of guessing', () => {
    const base = saved();
    expect(readProfileSubmission(form(base, base, { baseline: '{"displayName":1}' })).ok).toBe(false);
    expect(readProfileSubmission(form(base, base, { skills: '[{"id":"x"}]' })).ok).toBe(false);
    expect(readProfileSubmission(form(base, base, { links: 'nope' })).ok).toBe(false);
  });
});

describe('profile validation', () => {
  it('mirrors the server rules and points every message at a control', () => {
    const values: ProfileFormValues = {
      displayName: '   ',
      bio: 'ok\0',
      skills: [{ id: 'bad id', name: 'x' }, { id: 'dup', name: '' }, { id: 'dup', name: 'y'.repeat(81) }],
      links: [
        { id: 'l1', label: '', url: 'example.com' },
        { id: 'l2', label: 'Creds', url: 'https://user:pw@example.com/' },
        { id: 'l3', label: 'Ftp', url: 'ftp://example.com/' },
      ],
    };
    const errors = validateProfileForm(values, LIMITS);
    const targets = errors.map((error) => error.target);
    expect(targets).toContain(fieldId('displayName'));
    expect(targets).toContain(fieldId('bio'));
    expect(targets).toContain(controlId('skill', 'bad id', 'name'));
    expect(targets).toContain(controlId('skill', 'dup', 'name'));
    expect(targets).toContain(controlId('link', 'l1', 'label'));
    expect(targets).toContain(controlId('link', 'l1', 'url'));
    expect(targets).toContain(controlId('link', 'l2', 'url'));
    expect(targets).toContain(controlId('link', 'l3', 'url'));
    expect(errors.some((error) => error.message === 'Reload the page; a skill row is duplicated.')).toBe(true);
    expect(errors.some((error) => error.message === 'Keep a skill to 80 characters.')).toBe(true);
  });

  it('accepts the saved shape and bounds the collections', () => {
    expect(validateProfileForm(saved(), LIMITS)).toEqual([]);
    const many = { ...saved(), skills: Array.from({ length: 31 }, (_, n) => ({ id: `s${n}`, name: `Skill ${n}` })) };
    expect(validateProfileForm(many, LIMITS).map((error) => error.message)).toEqual(['Keep to 30 skills.']);
    expect(linkUrlProblem('https://example.com/path?q=1#x', 2048)).toBeNull();
    expect(linkUrlProblem(`https://example.com/${'a'.repeat(2048)}`, 2048)).not.toBeNull();
  });

  it('generates ids the server accepts', () => {
    expect(newRowId()).toMatch(/^[A-Za-z0-9_-]{1,80}$/);
  });

  it('checks only the named fields, and a named collection whole', () => {
    const legacy: ProfileFormValues = { ...saved(), displayName: '', bio: 'b'.repeat(4001) };
    expect(validateProfileForm(legacy, LIMITS, ['skills', 'links'])).toEqual([]);
    expect(validateProfileForm(legacy, LIMITS, ['displayName']).map((error) => error.target)).toEqual([fieldId('displayName')]);
    expect(validateProfileForm(legacy, LIMITS, ['bio']).map((error) => error.message)).toEqual(['Keep the bio to 4000 characters.']);
    expect(validateProfileForm(legacy, LIMITS).map((error) => error.field)).toEqual(['displayName', 'bio']);
    const tooMany = { ...legacy, skills: Array.from({ length: 31 }, (_, n) => ({ id: `s${n}`, name: n === 3 ? '' : `Skill ${n}` })) };
    expect(validateProfileForm(tooMany, LIMITS, ['skills']).map((error) => error.message)).toEqual(['Keep to 30 skills.', 'Enter a skill.']);
  });
});

describe('profile diff', () => {
  it('sends exactly the dirty fields with their original saved values as expected', () => {
    const base = saved();
    const draft = { ...base, skills: [base.skills[1]!, base.skills[0]!] };
    const diff = diffProfile(base, draft);
    expect(diff.dirty).toEqual(['skills']);
    expect(diff.patch).toEqual({ skills: [{ id: 's2', name: 'SQL' }, { id: 's1', name: 'Rust' }] });
    expect(diff.expected).toEqual({ skills: base.skills });
    expect(Object.keys(diff.patch)).toEqual(Object.keys(diff.expected));
  });

  it('treats an address retyped in a different spelling as clean and a bio edit as dirty', () => {
    const base = saved();
    const same = { ...base, links: [{ id: 'l1', label: 'Site', url: 'HTTPS://example.com' }] };
    expect(diffProfile(base, same).dirty).toEqual([]);
    const bio = diffProfile(base, { ...base, bio: `${base.bio}\nmore` });
    expect(bio.patch).toEqual({ bio: `${base.bio}\nmore` });
    expect(bio.expected).toEqual({ bio: base.bio });
  });

  it('keeps ids stable while moving and removing rows and ignores impossible moves', () => {
    const rows = saved().skills;
    expect(moveRow(rows, 's2', -1).map((row) => row.id)).toEqual(['s2', 's1']);
    expect(moveRow(rows, 's1', -1).map((row) => row.id)).toEqual(['s1', 's2']);
    expect(moveRow(rows, 'missing', 1)).toEqual(rows);
    expect(removeRow(rows, 's1')).toEqual([{ id: 's2', name: 'SQL' }]);
  });
});

describe('reload merge', () => {
  it('recognises a save that went through and adopts the saved profile', () => {
    const base = saved();
    const draft = { ...base, bio: 'new bio' };
    const merged = mergeReloadedProfile(base, draft, { ...base, bio: 'new bio' });
    expect(merged.persisted).toBe(true);
    expect(merged.kept).toEqual([]);
    expect(merged.draft).toEqual({ ...base, bio: 'new bio' });
  });

  it('keeps edited fields as typed over the fresh baseline and takes fresh values for untouched fields', () => {
    const base = saved();
    const draft = { ...base, bio: 'mine' };
    const fresh = { ...base, bio: 'theirs', displayName: 'Ada L.' };
    const merged = mergeReloadedProfile(base, draft, fresh);
    expect(merged.persisted).toBe(false);
    expect(merged.kept).toEqual(['bio']);
    expect(merged.baseline).toEqual(fresh);
    expect(merged.draft).toEqual({ ...fresh, bio: 'mine' });
    expect(diffProfile(merged.baseline, merged.draft)).toMatchObject({ patch: { bio: 'mine' }, expected: { bio: 'theirs' } });
  });

  it('does not call a clean reload a save', () => {
    const base = saved();
    expect(mergeReloadedProfile(base, base, base).persisted).toBe(false);
  });
});

describe('save action core', () => {
  async function seeded() {
    const app = await createTestApp();
    await app.createSeedUser({ id: 'author', email: 'author@local.test', username: 'author', displayName: 'Author', password: 'password123', bio: '' });
    return { app, loaded: fromPublicProfile(await app.getPublicProfile('author')) };
  }

  it('persists the dirty fields and returns the saved projection', async () => {
    const { app, loaded } = await seeded();
    const draft = { ...loaded, bio: 'Hello\n  world', skills: [{ id: 's1', name: 'Rust' }], links: [{ id: 'l1', label: 'Site', url: 'HTTPS://Example.com' }] };
    const result = await runProfileSave(app, 'author', form(draft, loaded), LIMITS);
    expect(result.status).toBe('saved');
    if (result.status !== 'saved') return;
    expect(result.profile.bio).toBe('Hello\n  world');
    expect(result.profile.links).toEqual([{ id: 'l1', label: 'Site', url: 'https://example.com/' }]);
    const again = fromPublicProfile(await app.getPublicProfile('author'));
    expect(again).toEqual(result.profile);
    expect(again.skills).toEqual([{ id: 's1', name: 'Rust' }]);
  });

  it('sends nothing for a clean draft', async () => {
    const { app, loaded } = await seeded();
    const write = vi.spyOn(app, 'updateProfile');
    expect(await runProfileSave(app, 'author', form(loaded, loaded), LIMITS)).toEqual({ status: 'unchanged' });
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['\r\n', '\r'])('keeps an untouched stored %j biography unchanged after browser newline normalization', async (newline) => {
    const { app } = await seeded();
    const bio = `First${newline}Second`;
    await app.updateProfile('author', { bio }, { bio: '' });
    const loaded = fromPublicProfile(await app.getPublicProfile('author'));
    const write = vi.spyOn(app, 'updateProfile');
    const browserDraft = { ...loaded, bio: 'First\nSecond' };
    expect(await runProfileSave(app, 'author', form(browserDraft, loaded), LIMITS)).toEqual({ status: 'unchanged' });
    expect(write).not.toHaveBeenCalled();
    expect((await app.getPublicProfile('author')).bio).toBe(bio);
  });

  it.each(['\r\n', '\r'])('saves another field without rewriting an untouched %j biography', async (newline) => {
    const { app } = await seeded();
    const bio = `First${newline}Second`;
    await app.updateProfile('author', { bio }, { bio: '' });
    const loaded = fromPublicProfile(await app.getPublicProfile('author'));
    const write = vi.spyOn(app, 'updateProfile');
    const result = await runProfileSave(app, 'author', form({ ...loaded, displayName: 'Updated author', bio: 'First\nSecond' }, loaded), LIMITS);
    expect(result.status).toBe('saved');
    expect(write).toHaveBeenCalledExactlyOnceWith('author', { displayName: 'Updated author' }, { displayName: loaded.displayName });
    expect((await app.getPublicProfile('author')).bio).toBe(bio);
  });

  it('saves an explicitly retained LF bio after Reload against the exact fresh CRLF baseline', async () => {
    const { app } = await seeded();
    await app.updateProfile('author', { bio: 'Before' }, { bio: '' });
    const baseline = fromPublicProfile(await app.getPublicProfile('author'));
    const draft = { ...baseline, bio: 'After\nline' };
    await app.updateProfile('author', { bio: 'After\r\nline' }, { bio: 'Before' });
    const fresh = fromPublicProfile(await app.getPublicProfile('author'));
    const merged = mergeReloadedProfile(baseline, draft, fresh);
    expect(merged).toMatchObject({ persisted: false, kept: ['bio'] });
    const write = vi.spyOn(app, 'updateProfile');
    const result = await runProfileSave(app, 'author', form(merged.draft, merged.baseline, { bioIntent: '1' }), LIMITS);
    expect(result).toMatchObject({ status: 'saved', profile: { bio: 'After\nline' } });
    expect(write).toHaveBeenCalledExactlyOnceWith('author', { bio: 'After\nline' }, { bio: 'After\r\nline' });
    expect((await app.getPublicProfile('author')).bio).toBe('After\nline');
  });

  it('reports a stale baseline as a conflict and leaves the saved profile untouched', async () => {
    const { app, loaded } = await seeded();
    await app.updateProfile('author', { bio: 'Other tab' }, { bio: loaded.bio });
    const result = await runProfileSave(app, 'author', form({ ...loaded, bio: 'Mine' }, loaded), LIMITS);
    expect(result).toMatchObject({ status: 'rejected', reason: 'conflict' });
    expect((await app.getPublicProfile('author')).bio).toBe('Other tab');
  });

  it('returns local validation without writing and passes only the dirty fields to the contract', async () => {
    const loaded = saved();
    const updateProfile = vi.fn(async () => ({ username: 'author', projects: [], ...loaded, displayName: 'Ada Lovelace' }));
    const app = { updateProfile };
    const invalid = await runProfileSave(app, 'author', form({ ...loaded, displayName: '' }, loaded), LIMITS);
    expect(invalid.status).toBe('invalid');
    expect(updateProfile).not.toHaveBeenCalled();
    const ok = await runProfileSave(app, 'author', form({ ...loaded, displayName: 'Ada Lovelace' }, loaded), LIMITS);
    expect(updateProfile).toHaveBeenCalledWith('author', { displayName: 'Ada Lovelace' }, { displayName: 'Ada' });
    expect(ok).toMatchObject({ status: 'saved', profile: { displayName: 'Ada Lovelace' } });
  });

  /**
   * A stored profile behind the `updateProfile` contract as T066 specifies it: only the
   * patched fields are checked and written, `expected` must match the stored values of
   * those same fields, and the projection comes back. Legacy rows outside today's limits
   * can be seeded here without going through the seed path's own checks.
   */
  function legacyStore(stored: ProfileFormValues) {
    const state = { ...stored };
    const updateProfile = vi.fn(async (_actorId: string, patch: Partial<ProfileFormValues>, expected?: Partial<ProfileFormValues>) => {
      for (const key of Object.keys(expected ?? {}) as (keyof ProfileFormValues)[]) {
        if (JSON.stringify(expected![key]) !== JSON.stringify(state[key])) {
          throw Object.assign(new Error('conflict'), { code: 'CONFLICT' });
        }
      }
      Object.assign(state, patch);
      return { username: 'author', projects: [], ...state };
    });
    return { state, updateProfile, app: { updateProfile } };
  }

  it('accepts a skill-only edit while an untouched legacy empty name stays exactly as stored', async () => {
    const loaded: ProfileFormValues = { displayName: '', bio: 'old', skills: [], links: [] };
    const { state, updateProfile, app } = legacyStore(loaded);
    const draft = { ...loaded, skills: [{ id: 's1', name: 'Rust' }] };
    const result = await runProfileSave(app, 'author', form(draft, loaded), LIMITS);
    expect(result.status).toBe('saved');
    expect(updateProfile).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith('author', { skills: [{ id: 's1', name: 'Rust' }] }, { skills: [] });
    expect(state.skills).toEqual([{ id: 's1', name: 'Rust' }]);
    expect(state.displayName).toBe('');
    if (result.status === 'saved') expect(result.profile).toEqual({ ...loaded, skills: [{ id: 's1', name: 'Rust' }] });
  });

  it('accepts a skill-only edit while an untouched legacy over-long bio stays exactly as stored', async () => {
    const longBio = 'b'.repeat(4001);
    const loaded: ProfileFormValues = { displayName: 'Ada', bio: longBio, skills: [{ id: 's1', name: 'Rust' }], links: [] };
    const { state, updateProfile, app } = legacyStore(loaded);
    const draft = { ...loaded, skills: [{ id: 's1', name: 'Rust' }, { id: 's2', name: 'SQL' }] };
    const result = await runProfileSave(app, 'author', form(draft, loaded), LIMITS);
    expect(result.status).toBe('saved');
    expect(updateProfile).toHaveBeenCalledWith('author', { skills: draft.skills }, { skills: loaded.skills });
    expect(Object.keys(updateProfile.mock.calls[0]![1])).toEqual(['skills']);
    expect(state.skills).toEqual(draft.skills);
    expect(state.bio).toBe(longBio);
    expect(state.bio.length).toBe(4001);
  });

  it('reports a clean legacy form as unchanged without validating or writing', async () => {
    const loaded: ProfileFormValues = { displayName: '', bio: 'b'.repeat(4001), skills: [], links: [] };
    const { updateProfile, app } = legacyStore(loaded);
    expect(await runProfileSave(app, 'author', form(loaded, loaded), LIMITS)).toEqual({ status: 'unchanged' });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('still refuses a written empty name or over-long bio, even next to a valid skill edit', async () => {
    const loaded = saved();
    const { updateProfile, app } = legacyStore(loaded);
    const skills = [{ id: 's9', name: 'Go' }];
    const blankName = await runProfileSave(app, 'author', form({ ...loaded, displayName: '  ', skills }, loaded), LIMITS);
    expect(blankName).toMatchObject({ status: 'invalid', errors: [{ target: fieldId('displayName'), message: 'Enter a name.' }] });
    const longBio = await runProfileSave(app, 'author', form({ ...loaded, bio: 'x'.repeat(4001), skills }, loaded), LIMITS);
    expect(longBio).toMatchObject({ status: 'invalid', errors: [{ target: fieldId('bio'), message: 'Keep the bio to 4000 characters.' }] });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('still refuses an edit to a legacy field that leaves it outside the limits', async () => {
    const loaded: ProfileFormValues = { displayName: '', bio: 'b'.repeat(4001), skills: [], links: [] };
    const { updateProfile, app } = legacyStore(loaded);
    const result = await runProfileSave(app, 'author', form({ ...loaded, bio: `${loaded.bio}!` }, loaded), LIMITS);
    expect(result).toMatchObject({ status: 'invalid', errors: [{ target: fieldId('bio') }] });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('enforces every item and count rule on a changed collection next to untouched legacy text', async () => {
    const loaded: ProfileFormValues = { displayName: '', bio: 'b'.repeat(4001), skills: [], links: [] };
    const { updateProfile, app } = legacyStore(loaded);
    const skills = Array.from({ length: 31 }, (_, n) => ({ id: `s${n}`, name: `Skill ${n}` }));
    const tooMany = await runProfileSave(app, 'author', form({ ...loaded, skills }, loaded), LIMITS);
    expect(tooMany).toMatchObject({ status: 'invalid', errors: [{ target: addId('skills'), message: 'Keep to 30 skills.' }] });
    const links = [{ id: 'l1', label: 'Site', url: 'example.com' }];
    const badUrl = await runProfileSave(app, 'author', form({ ...loaded, links }, loaded), LIMITS);
    expect(badUrl).toMatchObject({ status: 'invalid', errors: [{ target: controlId('link', 'l1', 'url') }] });
    expect(badUrl.status === 'invalid' && badUrl.errors.every((error) => error.field === 'links')).toBe(true);
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('never shows error text from a failed write and treats unknown failures as unconfirmed', async () => {
    const loaded = saved();
    const app = { updateProfile: vi.fn(async () => { throw new Error('socket hang up: secret=abc'); }) };
    const result = await runProfileSave(app, 'author', form({ ...loaded, bio: 'x' }, loaded), LIMITS);
    expect(result).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(classifyProfileError('CONFLICT')).toBe('conflict');
    expect(classifyProfileError('INVALID_INPUT')).toBe('invalid');
    expect(classifyProfileError('UNAUTHORIZED')).toBe('forbidden');
    expect(classifyProfileError(null)).toBe('unconfirmed');
  });
});

describe('public links', () => {
  it('links only to http(s) addresses without credentials', () => {
    expect(safeLinkHref('https://example.com/a b')).toBe('https://example.com/a%20b');
    expect(safeLinkHref('javascript:alert(1)')).toBeNull();
    expect(safeLinkHref('https://u:p@example.com/')).toBeNull();
    expect(safeLinkHref('not a url')).toBeNull();
  });
});
