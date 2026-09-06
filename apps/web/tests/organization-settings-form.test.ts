import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type User } from '@multiplayer/server';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../lib/actor';
import { getApp } from '../lib/app-instance';
import {
  readOrganizationAction,
  saveOrganizationAction,
} from '../app/o/[orgSlug]/settings/actions';
import {
  ORGANIZATION_MESSAGES,
  ORGANIZATION_RELOAD_FAILED,
  classifyOrganizationError,
  confirmOrganizationResponse,
  confirmationStale,
  diffOrganization,
  fieldId,
  fromOrganization,
  isOrganizationOwner,
  mergeReloadedOrganization,
  organizationWebsiteHref,
  readOrganizationSubmission,
  runOrganizationSave,
  validateOrganizationForm,
  websiteProblem,
  type OrganizationFormValues,
  type OrganizationLimits,
  type OrganizationPatch,
} from '../lib/organization-settings-form';

// The exported actions are exercised directly; only their session, app and cache doors are replaced.
vi.mock('../lib/actor', () => ({ currentActor: vi.fn(), requireActor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// Same numbers as the server's ORGANIZATION_DETAILS_LIMITS; the page passes the real constant.
const LIMITS: OrganizationLimits = { name: 100, description: 4000, websiteUrl: 2048 };
const SLUG = 'aster-labs';

const saved = (): OrganizationFormValues => ({
  name: 'Aster Labs',
  description: 'Line one\n\n  indented two',
  websiteUrl: 'https://aster.example/',
});

/** A form as the browser submits it: the website input sends '' for a cleared field. */
function form(
  draft: OrganizationFormValues,
  baseline: OrganizationFormValues,
  overrides: Record<string, string> = {},
  slug = SLUG,
): FormData {
  const data = new FormData();
  data.set('slug', slug);
  data.set('name', draft.name);
  data.set('description', draft.description);
  data.set('websiteUrl', draft.websiteUrl ?? '');
  data.set('baseline', JSON.stringify(baseline));
  for (const [key, value] of Object.entries(overrides)) data.set(key, value);
  return data;
}

describe('organization submission', () => {
  it('reads the draft and baseline exactly, folding only CRLF line endings in the description', () => {
    const base = saved();
    const result = readOrganizationSubmission(
      form({ ...base, description: 'a\r\nb\rc\n  d' }, base),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.slug).toBe(SLUG);
    expect(result.draft.description).toBe('a\nb\nc\n  d');
    expect(result.draft.name).toBe(base.name);
    expect(result.baseline).toEqual(base);
  });

  it('reads an empty website input as null and keeps whitespace text as typed', () => {
    const base = saved();
    const cleared = readOrganizationSubmission(form({ ...base, websiteUrl: null }, base));
    expect(cleared.ok && cleared.draft.websiteUrl).toBeNull();
    const spaces = readOrganizationSubmission(form({ ...base, websiteUrl: '  ' }, base));
    expect(spaces.ok && spaces.draft.websiteUrl).toBe('  ');
  });

  it('refuses a malformed baseline or a missing slug instead of guessing', () => {
    const base = saved();
    expect(readOrganizationSubmission(form(base, base, { baseline: '{"name":1}' })).ok).toBe(false);
    expect(
      readOrganizationSubmission(form(base, base, { baseline: '{"name":"a","description":"b"}' }))
        .ok,
    ).toBe(false);
    expect(readOrganizationSubmission(form(base, base, { baseline: 'nope' })).ok).toBe(false);
    expect(readOrganizationSubmission(form(base, base, {}, '')).ok).toBe(false);
  });

  it('requires every editable field exactly once as text, so a damaged form cannot clear saved content', () => {
    const base = saved();
    for (const name of ['slug', 'baseline', 'name', 'description', 'websiteUrl']) {
      const missing = form(base, base);
      missing.delete(name);
      expect(readOrganizationSubmission(missing).ok, `missing ${name}`).toBe(false);
      const duplicated = form(base, base);
      duplicated.append(name, duplicated.get(name) as string);
      expect(readOrganizationSubmission(duplicated).ok, `duplicate ${name}`).toBe(false);
      const file = form(base, base);
      file.set(name, new Blob(['x'], { type: 'text/plain' }), 'x.txt');
      expect(readOrganizationSubmission(file).ok, `file ${name}`).toBe(false);
    }
  });

  it('accepts an explicit clear of the website and an emptied description as present values', () => {
    const base = saved();
    const result = readOrganizationSubmission(
      form({ ...base, description: '', websiteUrl: null }, base),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft).toEqual({ ...base, description: '', websiteUrl: null });
  });

  it('reads the optional kept-fields marker strictly and defaults it to none', () => {
    const base = saved();
    const absent = readOrganizationSubmission(form(base, base));
    expect(absent.ok && absent.exact).toEqual([]);
    const kept = readOrganizationSubmission(form(base, base, { edited: '["description"]' }));
    expect(kept.ok && kept.exact).toEqual(['description']);
    expect(readOrganizationSubmission(form(base, base, { edited: '[]' })).ok).toBe(true);
    expect(readOrganizationSubmission(form(base, base, { edited: 'nope' })).ok).toBe(false);
    expect(readOrganizationSubmission(form(base, base, { edited: '["id"]' })).ok).toBe(false);
    expect(readOrganizationSubmission(form(base, base, { edited: '["name","name"]' })).ok).toBe(
      false,
    );
    expect(readOrganizationSubmission(form(base, base, { edited: '{"name":true}' })).ok).toBe(
      false,
    );
    const twice = form(base, base, { edited: '[]' });
    twice.append('edited', '[]');
    expect(readOrganizationSubmission(twice).ok).toBe(false);
  });

  it('ignores unrelated fields the framework adds without widening what may be edited', () => {
    const base = saved();
    const result = readOrganizationSubmission(
      form(base, base, { $ACTION_ID_x: '1', id: 'org_other', billingAccountId: 'b' }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.draft).sort()).toEqual(['description', 'name', 'websiteUrl']);
  });
});

describe('organization validation', () => {
  it('mirrors the server rules and points every message at a control', () => {
    const errors = validateOrganizationForm(
      { name: '   ', description: 'ok\0', websiteUrl: 'aster.example' },
      LIMITS,
    );
    expect(errors.map((error) => error.target)).toEqual([
      fieldId('name'),
      fieldId('description'),
      fieldId('websiteUrl'),
    ]);
    expect(errors.map((error) => error.field)).toEqual(['name', 'description', 'websiteUrl']);
  });

  it('accepts the saved shape, an empty description and a null website', () => {
    expect(validateOrganizationForm(saved(), LIMITS)).toEqual([]);
    expect(
      validateOrganizationForm({ name: 'A', description: '', websiteUrl: null }, LIMITS),
    ).toEqual([]);
  });

  it('takes only strict http(s) addresses without credentials, whitespace or control characters', () => {
    expect(websiteProblem('https://aster.example/path?q=1#x', 2048)).toBeNull();
    expect(websiteProblem('HTTP://Aster.Example', 2048)).toBeNull();
    expect(websiteProblem(null, 2048)).toBeNull();
    expect(websiteProblem('', 2048)).not.toBeNull();
    expect(websiteProblem('   ', 2048)).not.toBeNull();
    expect(websiteProblem('https://aster.example/a b', 2048)).not.toBeNull();
    expect(websiteProblem(' https://aster.example/', 2048)).not.toBeNull();
    expect(websiteProblem('https://aster.example/\t', 2048)).not.toBeNull();
    expect(websiteProblem('https://user:pw@aster.example/', 2048)).not.toBeNull();
    expect(websiteProblem('https://user@aster.example/', 2048)).not.toBeNull();
    expect(websiteProblem('ftp://aster.example/', 2048)).not.toBeNull();
    expect(websiteProblem('javascript:alert(1)', 2048)).not.toBeNull();
    expect(websiteProblem(`https://aster.example/${'a'.repeat(2048)}`, 2048)).not.toBeNull();
    expect(websiteProblem(`https://aster.example/${'a'.repeat(2020)}`, 2048)).toBeNull();
  });

  it('checks only the named fields so an untouched legacy name is neither reported nor rewritten', () => {
    const legacy: OrganizationFormValues = {
      name: '',
      description: 'd'.repeat(4001),
      websiteUrl: null,
    };
    expect(validateOrganizationForm(legacy, LIMITS, ['websiteUrl'])).toEqual([]);
    expect(
      validateOrganizationForm(legacy, LIMITS, ['name']).map((error) => error.message),
    ).toEqual(['Enter a name.']);
    expect(
      validateOrganizationForm(legacy, LIMITS, ['description']).map((error) => error.message),
    ).toEqual(['Keep the description to 4000 characters.']);
    expect(validateOrganizationForm(legacy, LIMITS).map((error) => error.field)).toEqual([
      'name',
      'description',
    ]);
  });
});

describe('organization diff', () => {
  it('sends exactly the dirty fields with their original saved values as expected', () => {
    const base = saved();
    const diff = diffOrganization(base, { ...base, name: 'Aster Labs Ltd' });
    expect(diff.dirty).toEqual(['name']);
    expect(diff.patch).toEqual({ name: 'Aster Labs Ltd' });
    expect(diff.expected).toEqual({ name: 'Aster Labs' });
    expect(Object.keys(diff.patch)).toEqual(Object.keys(diff.expected));
  });

  it('clears a website explicitly with null and expects the saved address', () => {
    const base = saved();
    const diff = diffOrganization(base, { ...base, websiteUrl: null });
    expect(diff.patch).toEqual({ websiteUrl: null });
    expect(diff.expected).toEqual({ websiteUrl: 'https://aster.example/' });
    const set = diffOrganization({ ...base, websiteUrl: null }, base);
    expect(set.patch).toEqual({ websiteUrl: 'https://aster.example/' });
    expect(set.expected).toEqual({ websiteUrl: null });
  });

  it('treats an address retyped in a different spelling as clean and an edited description as dirty', () => {
    const base = saved();
    expect(diffOrganization(base, { ...base, websiteUrl: 'HTTPS://aster.example' }).dirty).toEqual(
      [],
    );
    const edited = diffOrganization(base, { ...base, description: `${base.description}\nmore` });
    expect(edited.patch).toEqual({ description: `${base.description}\nmore` });
    expect(edited.expected).toEqual({ description: base.description });
  });

  it('does not call a legacy CRLF description dirty when the browser shows it with LF', () => {
    const legacy: OrganizationFormValues = {
      name: 'Aster',
      description: 'one\r\ntwo\rthree',
      websiteUrl: null,
    };
    const shown = { ...legacy, description: 'one\ntwo\nthree' };
    expect(diffOrganization(legacy, shown).dirty).toEqual([]);
    const edited = diffOrganization(legacy, { ...shown, description: 'one\ntwo\nthree\nfour' });
    expect(edited.patch).toEqual({ description: 'one\ntwo\nthree\nfour' });
    expect(edited.expected).toEqual({ description: 'one\r\ntwo\rthree' });
  });
});

describe('reload merge', () => {
  it('recognises a save that went through and adopts the saved organization', () => {
    const base = saved();
    const draft = { ...base, description: 'new text', websiteUrl: 'HTTPS://New.Example' };
    const merged = mergeReloadedOrganization(base, draft, {
      ...base,
      description: 'new text',
      websiteUrl: 'https://new.example/',
    });
    expect(merged.persisted).toBe(true);
    expect(merged.kept).toEqual([]);
    expect(merged.draft).toEqual({
      ...base,
      description: 'new text',
      websiteUrl: 'https://new.example/',
    });
  });

  it('keeps edited fields as typed over the fresh baseline and takes fresh values for untouched fields', () => {
    const base = saved();
    const draft = { ...base, description: 'mine' };
    const fresh = { ...base, description: 'theirs', name: 'Aster Labs Ltd' };
    const merged = mergeReloadedOrganization(base, draft, fresh);
    expect(merged.persisted).toBe(false);
    expect(merged.kept).toEqual(['description']);
    expect(merged.baseline).toEqual(fresh);
    expect(merged.draft).toEqual({ ...fresh, description: 'mine' });
    expect(diffOrganization(merged.baseline, merged.draft)).toMatchObject({
      patch: { description: 'mine' },
      expected: { description: 'theirs' },
    });
  });

  it('does not call a clean reload a save', () => {
    const base = saved();
    expect(mergeReloadedOrganization(base, base, base).persisted).toBe(false);
  });

  it('does not call a requested LF description persisted when the fresh read holds CRLF', () => {
    const base = { ...saved(), description: 'Before' };
    const draft = { ...base, description: 'After\nline' };
    const merged = mergeReloadedOrganization(base, draft, {
      ...base,
      description: 'After\r\nline',
    });
    expect(merged.persisted).toBe(false);
    expect(merged.kept).toEqual(['description']);
    expect(merged.draft.description).toBe('After\nline');
    expect(merged.baseline.description).toBe('After\r\nline');
    // The kept field compares exactly on the next save: the exact LF text goes out, the CRLF bytes are expected.
    const next = diffOrganization(merged.baseline, merged.draft, merged.kept);
    expect(next.dirty).toEqual(['description']);
    expect(next.patch).toEqual({ description: 'After\nline' });
    expect(next.expected).toEqual({ description: 'After\r\nline' });
    expect(confirmationStale(merged.baseline, merged.draft, merged.kept)).toBe(true);
  });

  it('calls a requested description persisted only on an exact match', () => {
    const base = { ...saved(), description: 'Before' };
    const draft = { ...base, description: 'After\nline' };
    const merged = mergeReloadedOrganization(base, draft, { ...base, description: 'After\nline' });
    expect(merged.persisted).toBe(true);
    expect(merged.kept).toEqual([]);
    expect(merged.draft).toEqual({ ...base, description: 'After\nline' });
    expect(diffOrganization(merged.baseline, merged.draft, merged.kept).dirty).toEqual([]);
  });

  it('still treats an untouched legacy CRLF description shown as LF as not edited on reload', () => {
    const legacy = { ...saved(), description: 'one\r\ntwo' };
    const shown = { ...legacy, description: 'one\ntwo' };
    const merged = mergeReloadedOrganization(legacy, shown, legacy);
    expect(merged.persisted).toBe(false);
    expect(merged.kept).toEqual([]);
    expect(merged.draft).toEqual(legacy);
    expect(diffOrganization(merged.baseline, merged.draft, merged.kept).dirty).toEqual([]);
    // A website retyped in another spelling is held canonically and counts as persisted.
    const site = mergeReloadedOrganization(
      { ...legacy, websiteUrl: null },
      { ...legacy, websiteUrl: 'HTTPS://Aster.Example' },
      legacy,
    );
    expect(site.persisted).toBe(true);
  });
});

describe('confirmation visibility', () => {
  it('keeps a Saved or Unchanged confirmation only while the draft equals the saved baseline', () => {
    const base = saved();
    expect(confirmationStale(base, base)).toBe(false);
    expect(confirmationStale(base, { ...base, name: 'UNSAVED new edit' })).toBe(true);
    expect(confirmationStale(base, { ...base, description: `${base.description}!` })).toBe(true);
    expect(confirmationStale(base, { ...base, websiteUrl: null })).toBe(true);
    // Typing and then restoring the saved text is not a new draft; nor is the browser's LF view of legacy CRLF.
    expect(confirmationStale(base, { ...base, websiteUrl: 'HTTPS://aster.example' })).toBe(false);
    expect(
      confirmationStale({ ...base, description: 'a\r\nb' }, { ...base, description: 'a\nb' }),
    ).toBe(false);
    expect(
      confirmationStale({ ...base, description: 'a\r\nb' }, { ...base, description: 'a\nb' }, [
        'description',
      ]),
    ).toBe(true);
  });
});

describe('response confirmation', () => {
  const returned = () => ({
    id: 'org_1',
    slug: SLUG,
    billingAccountId: 'b',
    createdAt: 1,
    ...saved(),
  });

  it('confirms only the requested organization holding every requested value', () => {
    const patch: OrganizationPatch = { name: 'Aster Labs', websiteUrl: 'HTTPS://Aster.Example' };
    expect(confirmOrganizationResponse(SLUG, patch, returned())).toEqual(saved());
    expect(confirmOrganizationResponse(SLUG, {}, returned())).toEqual(saved());
  });

  it('leaves a wrong identity, disagreeing metadata or a malformed record unconfirmed', () => {
    expect(
      confirmOrganizationResponse(SLUG, { name: 'Aster Labs' }, { ...returned(), slug: 'other' }),
    ).toBeNull();
    expect(confirmOrganizationResponse(SLUG, { name: 'Renamed' }, returned())).toBeNull();
    expect(confirmOrganizationResponse(SLUG, { description: 'x' }, returned())).toBeNull();
    expect(confirmOrganizationResponse(SLUG, { websiteUrl: null }, returned())).toBeNull();
    expect(
      confirmOrganizationResponse(SLUG, { websiteUrl: 'https://other.example/' }, returned()),
    ).toBeNull();
    expect(
      confirmOrganizationResponse(SLUG, {}, { ...returned(), websiteUrl: undefined }),
    ).toBeNull();
    expect(confirmOrganizationResponse(SLUG, {}, null)).toBeNull();
    expect(confirmOrganizationResponse(SLUG, {}, 'ok')).toBeNull();
  });

  it('requires a submitted description back byte for byte, not merely with folded line endings', () => {
    const record = { ...returned(), description: 'a\r\nb' };
    expect(confirmOrganizationResponse(SLUG, { description: 'a\nb' }, record)).toBeNull();
    expect(confirmOrganizationResponse(SLUG, { description: 'a\r\nb' }, record)).toEqual({
      ...saved(),
      description: 'a\r\nb',
    });
    // An untouched legacy CRLF description that was not in the patch does not block confirmation.
    expect(confirmOrganizationResponse(SLUG, { name: 'Aster Labs' }, record)).toEqual({
      ...saved(),
      description: 'a\r\nb',
    });
  });
});

describe('server actions', () => {
  const owner = { id: 'owner', username: 'owner', displayName: 'Owner' } as User;
  const record = () => ({
    id: 'org_1',
    slug: SLUG,
    billingAccountId: 'b',
    createdAt: 1,
    ...saved(),
  });

  beforeEach(() => {
    vi.mocked(currentActor).mockReset();
    vi.mocked(getApp).mockReset();
    vi.mocked(revalidatePath).mockReset();
  });

  it('returns a local forbidden rejection for an expired session instead of redirecting, and calls nothing', async () => {
    vi.mocked(currentActor).mockResolvedValue(null);
    const base = saved();
    const result = await saveOrganizationAction(
      { status: 'idle' },
      form({ ...base, name: 'Renamed' }, base),
    );
    expect(result).toEqual({
      status: 'rejected',
      reason: 'forbidden',
      message: ORGANIZATION_MESSAGES.forbidden,
    });
    expect(getApp).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('returns a failed read for an expired session without touching the app', async () => {
    vi.mocked(currentActor).mockResolvedValue(null);
    expect(await readOrganizationAction(SLUG)).toEqual({
      status: 'failed',
      message: ORGANIZATION_RELOAD_FAILED,
    });
    expect(getApp).not.toHaveBeenCalled();
  });

  it('saves for a live session with the actor from the session and revalidates both organization paths', async () => {
    vi.mocked(currentActor).mockResolvedValue(owner);
    const updateOrganizationDetails = vi.fn(async () => ({ ...record(), name: 'Renamed' }));
    vi.mocked(getApp).mockResolvedValue({ updateOrganizationDetails } as never);
    const base = saved();
    const result = await saveOrganizationAction(
      { status: 'idle' },
      form({ ...base, name: 'Renamed' }, base),
    );
    expect(result).toEqual({ status: 'saved', organization: { ...base, name: 'Renamed' } });
    expect(updateOrganizationDetails).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { name: 'Renamed' },
      { name: 'Aster Labs' },
    );
    expect(vi.mocked(revalidatePath).mock.calls.map((call) => call[0])).toEqual([
      `/o/${SLUG}`,
      `/o/${SLUG}/settings`,
    ]);
  });

  it('reads for a live session and confirms the returned identity', async () => {
    vi.mocked(currentActor).mockResolvedValue(owner);
    vi.mocked(getApp).mockResolvedValue({ getOrganization: vi.fn(async () => record()) } as never);
    expect(await readOrganizationAction(SLUG)).toEqual({ status: 'loaded', organization: saved() });
    vi.mocked(getApp).mockResolvedValue({
      getOrganization: vi.fn(async () => ({ ...record(), slug: 'other' })),
    } as never);
    expect(await readOrganizationAction(SLUG)).toEqual({
      status: 'failed',
      message: ORGANIZATION_RELOAD_FAILED,
    });
  });

  it('reports session or app failures as unconfirmed or failed without raw error text and without revalidating', async () => {
    const base = saved();
    vi.mocked(currentActor).mockRejectedValue(new Error('session store down: token=abc'));
    const save = await saveOrganizationAction(
      { status: 'idle' },
      form({ ...base, name: 'Renamed' }, base),
    );
    expect(save).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    expect(JSON.stringify(save)).not.toContain('token=abc');
    const read = await readOrganizationAction(SLUG);
    expect(read).toEqual({ status: 'failed', message: ORGANIZATION_RELOAD_FAILED });
    vi.mocked(currentActor).mockResolvedValue(owner);
    vi.mocked(getApp).mockRejectedValue(new Error('no database: secret=xyz'));
    const noApp = await saveOrganizationAction(
      { status: 'idle' },
      form({ ...base, name: 'Renamed' }, base),
    );
    expect(noApp).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    expect(JSON.stringify(noApp)).not.toContain('secret');
    expect(await readOrganizationAction(SLUG)).toEqual({
      status: 'failed',
      message: ORGANIZATION_RELOAD_FAILED,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('save action core', () => {
  async function seeded() {
    const app = new MultiplayerApp();
    await app.createSeedUser({
      id: 'owner',
      email: 'owner@local.test',
      username: 'owner',
      displayName: 'Owner',
      password: 'password123',
      bio: '',
    });
    await app.createSeedUser({
      id: 'other',
      email: 'other@local.test',
      username: 'other',
      displayName: 'Other',
      password: 'password123',
      bio: '',
    });
    await app.createOrganization('owner', { name: 'Aster Labs', slug: SLUG });
    return { app, loaded: fromOrganization(await app.getOrganization(SLUG, 'owner')) };
  }

  it('loads a fresh organization with an empty description and a null website', async () => {
    const { loaded } = await seeded();
    expect(loaded).toEqual({ name: 'Aster Labs', description: '', websiteUrl: null });
  });

  it('persists the dirty fields exactly and returns the saved values with a canonical website', async () => {
    const { app, loaded } = await seeded();
    const draft = {
      ...loaded,
      description: 'Hello\n  world\n',
      websiteUrl: 'HTTPS://Aster.Example',
    };
    const result = await runOrganizationSave(app, 'owner', form(draft, loaded), LIMITS);
    expect(result).toEqual({
      status: 'saved',
      organization: {
        name: 'Aster Labs',
        description: 'Hello\n  world\n',
        websiteUrl: 'https://aster.example/',
      },
    });
    const again = fromOrganization(await app.getOrganization(SLUG, 'owner'));
    expect(again).toEqual({
      name: 'Aster Labs',
      description: 'Hello\n  world\n',
      websiteUrl: 'https://aster.example/',
    });
  });

  it('clears the website with an explicit null and reports it saved', async () => {
    const { app, loaded } = await seeded();
    const withSite = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, websiteUrl: 'https://aster.example/' }, loaded),
      LIMITS,
    );
    expect(withSite.status).toBe('saved');
    const base = fromOrganization(await app.getOrganization(SLUG, 'owner'));
    const write = vi.spyOn(app, 'updateOrganizationDetails');
    const cleared = await runOrganizationSave(
      app,
      'owner',
      form({ ...base, websiteUrl: null }, base),
      LIMITS,
    );
    expect(write).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { websiteUrl: null },
      { websiteUrl: 'https://aster.example/' },
    );
    expect(cleared).toMatchObject({ status: 'saved', organization: { websiteUrl: null } });
    expect((await app.getOrganization(SLUG, 'owner')).websiteUrl).toBeNull();
  });

  it('sends nothing for a clean draft', async () => {
    const { app, loaded } = await seeded();
    const write = vi.spyOn(app, 'updateOrganizationDetails');
    expect(await runOrganizationSave(app, 'owner', form(loaded, loaded), LIMITS)).toEqual({
      status: 'unchanged',
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('reports a stale baseline as a conflict and leaves the saved organization untouched', async () => {
    const { app, loaded } = await seeded();
    await app.updateOrganizationDetails(
      'owner',
      SLUG,
      { description: 'Other tab' },
      { description: loaded.description },
    );
    const result = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, description: 'Mine' }, loaded),
      LIMITS,
    );
    expect(result).toMatchObject({ status: 'rejected', reason: 'conflict' });
    expect((await app.getOrganization(SLUG, 'owner')).description).toBe('Other tab');
  });

  it('refuses a non-owner through the contract and writes nothing', async () => {
    const { app, loaded } = await seeded();
    const result = await runOrganizationSave(
      app,
      'other',
      form({ ...loaded, name: 'Taken' }, loaded),
      LIMITS,
    );
    // FORBIDDEN for a visible organization; the read boundary may instead answer NOT_FOUND for a hidden one.
    expect(result.status).toBe('rejected');
    expect(result.status === 'rejected' && ['forbidden', 'invalid'].includes(result.reason)).toBe(
      true,
    );
    expect((await app.getOrganization(SLUG, 'owner')).name).toBe('Aster Labs');
  });

  it('returns local validation without writing and passes only the dirty fields to the contract', async () => {
    const loaded = saved();
    const updateOrganizationDetails = vi.fn(async () => ({
      id: 'org_1',
      slug: SLUG,
      billingAccountId: 'b',
      createdAt: 1,
      ...loaded,
      name: 'Aster Labs Ltd',
    }));
    const app = { updateOrganizationDetails };
    const invalid = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, name: '' }, loaded),
      LIMITS,
    );
    expect(invalid).toMatchObject({
      status: 'invalid',
      errors: [{ target: fieldId('name'), message: 'Enter a name.' }],
    });
    expect(updateOrganizationDetails).not.toHaveBeenCalled();
    const ok = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, name: 'Aster Labs Ltd' }, loaded),
      LIMITS,
    );
    expect(updateOrganizationDetails).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { name: 'Aster Labs Ltd' },
      { name: 'Aster Labs' },
    );
    expect(ok).toMatchObject({ status: 'saved', organization: { name: 'Aster Labs Ltd' } });
  });

  it('refuses a malformed form and an unknown slug without touching the contract', async () => {
    const loaded = saved();
    const updateOrganizationDetails = vi.fn();
    const app = { updateOrganizationDetails };
    const broken = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, name: 'x' }, loaded, { baseline: '[]' }),
      LIMITS,
    );
    expect(broken).toMatchObject({ status: 'rejected', reason: 'invalid' });
    const noSlug = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, name: 'x' }, loaded, {}, ''),
      LIMITS,
    );
    expect(noSlug).toMatchObject({ status: 'rejected', reason: 'invalid' });
    expect(updateOrganizationDetails).not.toHaveBeenCalled();
  });

  /**
   * A stored organization behind the `updateOrganizationDetails` contract as T068
   * specifies it: only the patched fields are checked and written, `expected` must
   * match the stored values of those same fields, and the record comes back. Legacy
   * rows outside today's limits can be seeded here without the creation checks.
   */
  function legacyStore(stored: OrganizationFormValues, slug = SLUG) {
    const state = { ...stored };
    const updateOrganizationDetails = vi.fn(
      async (
        _actorId: string,
        requestedSlug: string,
        patch: OrganizationPatch,
        expected?: OrganizationPatch,
      ) => {
        if (requestedSlug !== slug)
          throw Object.assign(new Error('missing'), { code: 'NOT_FOUND' });
        for (const key of Object.keys(expected ?? {}) as (keyof OrganizationFormValues)[]) {
          if (expected![key] !== state[key])
            throw Object.assign(new Error('conflict'), { code: 'CONFLICT' });
        }
        Object.assign(state, patch);
        return { id: 'org_1', slug, billingAccountId: 'b', createdAt: 1, ...state };
      },
    );
    return { state, updateOrganizationDetails, app: { updateOrganizationDetails } };
  }

  it('accepts a website-only edit while an untouched legacy empty name stays exactly as stored', async () => {
    const loaded: OrganizationFormValues = { name: '', description: 'old', websiteUrl: null };
    const { state, updateOrganizationDetails, app } = legacyStore(loaded);
    const result = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, websiteUrl: 'https://aster.example/' }, loaded),
      LIMITS,
    );
    expect(result).toEqual({
      status: 'saved',
      organization: { ...loaded, websiteUrl: 'https://aster.example/' },
    });
    expect(updateOrganizationDetails).toHaveBeenCalledTimes(1);
    expect(updateOrganizationDetails).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { websiteUrl: 'https://aster.example/' },
      { websiteUrl: null },
    );
    expect(state.name).toBe('');
  });

  it('leaves an untouched legacy CRLF description exactly as stored when the browser submits it as LF', async () => {
    const loaded: OrganizationFormValues = {
      name: 'Aster',
      description: 'one\r\ntwo',
      websiteUrl: null,
    };
    const { state, updateOrganizationDetails, app } = legacyStore(loaded);
    // The browser submits the textarea as CRLF and the baseline JSON exactly; the name is the only edit.
    const result = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, name: 'Aster Labs' }, loaded),
      LIMITS,
    );
    expect(result.status).toBe('saved');
    expect(updateOrganizationDetails).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { name: 'Aster Labs' },
      { name: 'Aster' },
    );
    expect(Object.keys(updateOrganizationDetails.mock.calls[0]![2])).toEqual(['name']);
    expect(state.description).toBe('one\r\ntwo');
    const clean = await runOrganizationSave(
      app,
      'owner',
      form(
        { ...loaded, name: 'Aster Labs', description: 'one\ntwo' },
        { ...loaded, name: 'Aster Labs' },
      ),
      LIMITS,
    );
    expect(clean).toEqual({ status: 'unchanged' });
  });

  it('saves a kept LF description over a fresh CRLF baseline exactly, expecting the CRLF bytes', async () => {
    const loaded: OrganizationFormValues = {
      name: 'Aster',
      description: 'After\r\nline',
      websiteUrl: null,
    };
    const { state, updateOrganizationDetails, app } = legacyStore(loaded);
    const draft = { ...loaded, description: 'After\nline' };
    // Without the kept marker the folded comparison sees no edit and nothing is sent.
    expect(await runOrganizationSave(app, 'owner', form(draft, loaded), LIMITS)).toEqual({
      status: 'unchanged',
    });
    const result = await runOrganizationSave(
      app,
      'owner',
      form(draft, loaded, { edited: '["description"]' }),
      LIMITS,
    );
    expect(updateOrganizationDetails).toHaveBeenCalledTimes(1);
    expect(updateOrganizationDetails).toHaveBeenCalledWith(
      'owner',
      SLUG,
      { description: 'After\nline' },
      { description: 'After\r\nline' },
    );
    expect(result).toEqual({
      status: 'saved',
      organization: { ...loaded, description: 'After\nline' },
    });
    expect(state.description).toBe('After\nline');
  });

  it('reports a clean legacy form as unchanged without validating or writing', async () => {
    const loaded: OrganizationFormValues = {
      name: '',
      description: 'd'.repeat(4001),
      websiteUrl: null,
    };
    const { updateOrganizationDetails, app } = legacyStore(loaded);
    expect(await runOrganizationSave(app, 'owner', form(loaded, loaded), LIMITS)).toEqual({
      status: 'unchanged',
    });
    expect(updateOrganizationDetails).not.toHaveBeenCalled();
  });

  it('still refuses an edit that leaves a legacy field outside the limits', async () => {
    const loaded: OrganizationFormValues = {
      name: '',
      description: 'd'.repeat(4001),
      websiteUrl: null,
    };
    const { updateOrganizationDetails, app } = legacyStore(loaded);
    const result = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, description: `${loaded.description}!` }, loaded),
      LIMITS,
    );
    expect(result).toMatchObject({
      status: 'invalid',
      errors: [{ target: fieldId('description') }],
    });
    expect(updateOrganizationDetails).not.toHaveBeenCalled();
  });

  it('leaves a save unconfirmed when the contract returns another organization or disagreeing values', async () => {
    const loaded = saved();
    const wrongSlug = {
      updateOrganizationDetails: vi.fn(async () => ({
        id: 'x',
        slug: 'other',
        billingAccountId: 'b',
        createdAt: 1,
        ...loaded,
        name: 'Renamed',
      })),
    };
    expect(
      await runOrganizationSave(
        wrongSlug,
        'owner',
        form({ ...loaded, name: 'Renamed' }, loaded),
        LIMITS,
      ),
    ).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    const wrongValue = {
      updateOrganizationDetails: vi.fn(async () => ({
        id: 'x',
        slug: SLUG,
        billingAccountId: 'b',
        createdAt: 1,
        ...loaded,
      })),
    };
    expect(
      await runOrganizationSave(
        wrongValue,
        'owner',
        form({ ...loaded, name: 'Renamed' }, loaded),
        LIMITS,
      ),
    ).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    const malformed = { updateOrganizationDetails: vi.fn(async () => undefined as never) };
    expect(
      await runOrganizationSave(
        malformed,
        'owner',
        form({ ...loaded, name: 'Renamed' }, loaded),
        LIMITS,
      ),
    ).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
  });

  it('never shows error text from a failed write and treats unknown failures as unconfirmed', async () => {
    const loaded = saved();
    const app = {
      updateOrganizationDetails: vi.fn(async () => {
        throw new Error('socket hang up: secret=abc');
      }),
    };
    const result = await runOrganizationSave(
      app,
      'owner',
      form({ ...loaded, description: 'x' }, loaded),
      LIMITS,
    );
    expect(result).toMatchObject({ status: 'rejected', reason: 'unconfirmed' });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(classifyOrganizationError('CONFLICT')).toBe('conflict');
    expect(classifyOrganizationError('INVALID_INPUT')).toBe('invalid');
    expect(classifyOrganizationError('NOT_FOUND')).toBe('invalid');
    expect(classifyOrganizationError('FORBIDDEN')).toBe('forbidden');
    expect(classifyOrganizationError('UNAUTHORIZED')).toBe('forbidden');
    expect(classifyOrganizationError(null)).toBe('unconfirmed');
  });

  it('lets a fresh read after a lost response confirm the save truthfully', async () => {
    const { app, loaded } = await seeded();
    const draft = {
      ...loaded,
      description: 'Typed before the connection dropped',
      websiteUrl: 'https://aster.example/',
    };
    // The write reached the server, but the answer never came back to the client.
    await app.updateOrganizationDetails(
      'owner',
      SLUG,
      diffOrganization(loaded, draft).patch,
      diffOrganization(loaded, draft).expected,
    );
    const fresh = fromOrganization(await app.getOrganization(SLUG, 'owner'));
    const merged = mergeReloadedOrganization(loaded, draft, fresh);
    expect(merged.persisted).toBe(true);
    expect(merged.draft).toEqual(fresh);
    // A retry of the same form now compares against a stale baseline and is refused, not repeated.
    expect(await runOrganizationSave(app, 'owner', form(draft, loaded), LIMITS)).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
    });
    expect(
      await runOrganizationSave(app, 'owner', form(merged.draft, merged.baseline), LIMITS),
    ).toEqual({ status: 'unchanged' });
  });
});

describe('overview', () => {
  it('offers editing only to the member entry with the owner role for this user', () => {
    const members = [
      { userId: 'owner', role: 'ORG_OWNER', displayName: 'Owner' },
      { userId: 'admin', role: 'ORG_ADMIN', displayName: 'Admin' },
    ];
    expect(isOrganizationOwner(members, 'owner')).toBe(true);
    expect(isOrganizationOwner(members, 'admin')).toBe(false);
    expect(isOrganizationOwner(members, 'stranger')).toBe(false);
    expect(isOrganizationOwner(members, null)).toBe(false);
    expect(isOrganizationOwner([], 'owner')).toBe(false);
  });

  it('links only to a safe http(s) website and shows nothing for a null or unsafe one', () => {
    expect(organizationWebsiteHref('https://aster.example/')).toBe('https://aster.example/');
    expect(organizationWebsiteHref(null)).toBeNull();
    expect(organizationWebsiteHref('javascript:alert(1)')).toBeNull();
    expect(organizationWebsiteHref('https://u:p@aster.example/')).toBeNull();
    expect(organizationWebsiteHref('aster.example')).toBeNull();
  });
});
