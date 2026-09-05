import { expect, test } from 'vitest';
import {
  CREATOR_PLAN_LINES,
  CREATOR_PLAN_STATUS,
  CROWDFUNDING_PREREQUISITE,
  KINDS,
  SLUG_MAX,
  TAGLINE_MAX,
  VISIBILITIES,
  deriveSlug,
  isSlugCustom,
  pricingSentence,
  readProjectFormValues,
  rejectionMessage,
  slugify,
  validateProjectForm,
  emptyProjectFormValues,
} from '../lib/project-create-form';

test('slugify produces routable addresses', () => {
  expect(slugify('Night Market 0.3')).toBe('night-market-0-3');
  expect(slugify('  Ünïcode   Café!! ')).toBe('unicode-cafe');
  expect(slugify('---')).toBe('');
  expect(slugify('a'.repeat(SLUG_MAX + 10)).length).toBe(SLUG_MAX);
  expect(slugify('x'.repeat(SLUG_MAX - 1) + '-y')).not.toMatch(/-$/);
});

test('a deliberately edited slug survives a name change; a cleared slug is derived again', () => {
  expect(deriveSlug('New Name', 'old-name', false)).toBe('new-name');
  expect(deriveSlug('New Name', 'my-own-slug', true)).toBe('my-own-slug');
  expect(deriveSlug('New Name', '', true)).toBe('new-name');
  expect(isSlugCustom({ name: 'Neon Colony', slug: 'neon-colony' })).toBe(false);
  expect(isSlugCustom({ name: 'Neon Colony', slug: 'neon' })).toBe(true);
  expect(isSlugCustom({ name: 'Neon Colony', slug: '' })).toBe(false);
});

test('validation reports each ordinary mistake next to its field and keeps enums strict', () => {
  const result = validateProjectForm({
    ...emptyProjectFormValues(),
    name: '',
    slug: 'Bad Slug',
    tagline: 't'.repeat(TAGLINE_MAX + 1),
    visibility: 'SECRET',
    kind: 'OPEN_SOURCE',
  });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.errors.map((error) => error.field)).toEqual(['name', 'slug', 'tagline', 'visibility']);
});

test('a valid form becomes createProject input with optional keys only when set', () => {
  const values = readProjectFormValues(
    (() => {
      const form = new FormData();
      form.set('name', '  Orbital Maps ');
      form.set('slug', 'orbital-maps');
      form.set('tagline', ' Satellite visualization ');
      form.set('description', '# Orbital\n\n  indented line');
      form.set('visibility', 'PUBLIC');
      form.set('kind', 'OPEN_SOURCE');
      form.set('category', '');
      form.set('license', '  ');
      return form;
    })(),
  );
  const result = validateProjectForm(values);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.input).toEqual({
    name: 'Orbital Maps',
    slug: 'orbital-maps',
    tagline: 'Satellite visualization',
    descriptionMarkdown: '# Orbital\n\n  indented line',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  expect('category' in result.input).toBe(false);
  expect('licenseSpdx' in result.input).toBe(false);

  const withExtras = validateProjectForm({ ...values, category: ' science ', license: 'Apache-2.0' });
  expect(withExtras.ok && withExtras.input.category).toBe('science');
  expect(withExtras.ok && withExtras.input.licenseSpdx).toBe('Apache-2.0');
});

test('all three visibilities and all three kinds remain offered', () => {
  expect([...VISIBILITIES]).toEqual(['PUBLIC', 'UNLISTED', 'PRIVATE']);
  expect([...KINDS]).toEqual(['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL']);
  expect(emptyProjectFormValues()).toMatchObject({ visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
});

test('creating is free for every choice; kind never changes the sentence and no amount appears in it', () => {
  for (const visibility of VISIBILITIES) {
    const sentences = KINDS.map((kind) => pricingSentence({ visibility, kind }));
    expect(new Set(sentences).size).toBe(1);
    for (const sentence of sentences) {
      expect(sentence).toMatch(/^Free to create\./);
      expect(sentence).toMatch(/Nothing is charged/);
      expect(sentence).not.toMatch(/\$|€|\d+ per|per month/);
      expect(sentence).not.toMatch(/open source|open-source|only private|paid/i);
    }
  }
});

test('public visibility says no token campaign is published; unlisted and private mention no plan at all', () => {
  const publicSentence = pricingSentence({ visibility: 'PUBLIC', kind: 'COMMUNITY_JAM' });
  expect(publicSentence).toBe(pricingSentence({ visibility: 'PUBLIC', kind: 'OPEN_SOURCE' }));
  expect(publicSentence).toMatch(/no creator plan starts/);
  expect(publicSentence).toMatch(/no token campaign is published/);

  for (const visibility of ['UNLISTED', 'PRIVATE']) {
    const sentence = pricingSentence({ visibility, kind: 'PRIVATE_COMMERCIAL' });
    expect(sentence).toBe('Free to create. Nothing is charged and no plan starts.');
    expect(sentence).not.toMatch(/creator|private plan|pricing|campaign/i);
  }
});

test('the crowdfunding prerequisite names the open-source license and public GitHub repository without claiming either', () => {
  expect(CROWDFUNDING_PREREQUISITE).toMatch(/does not publish a token campaign/);
  expect(CROWDFUNDING_PREREQUISITE).toMatch(/open-source license/);
  expect(CROWDFUNDING_PREREQUISITE).toMatch(/public GitHub repository/);
  expect(CROWDFUNDING_PREREQUISITE).toMatch(/confirmed later by the maintainers/);
  expect(CROWDFUNDING_PREREQUISITE).not.toMatch(/MIT|verified|ready|eligible|\$/);
});

test('the beta creator policy preserves free projects and labels future paid publication', () => {
  const text = CREATOR_PLAN_LINES.join(' ');
  expect(CREATOR_PLAN_LINES).toHaveLength(4);
  expect(CREATOR_PLAN_LINES[0]).toBe('Public projects created during beta stay free.');
  expect(text).toContain('$25/month');
  expect(text).toContain('three active published campaigns');
  expect(text).toContain('$10/month');
  expect(text).toMatch(/Archiving a campaign will free its slot/);
  expect(text).not.toMatch(/\$\d+ per (user|seat|member)|inference|hosting|private/i);

  expect(CREATOR_PLAN_STATUS).toMatch(/Publishing new projects after beta will require a paid creator account/);
  expect(CREATOR_PLAN_STATUS).toMatch(/checkout is not active/);
  expect(CREATOR_PLAN_STATUS).toMatch(/Create additional public projects free during beta/);
  expect(CREATOR_PLAN_STATUS).toContain('They stay free after beta.');
  expect(CREATOR_PLAN_STATUS).toMatch(/Joining is free/);
  expect(CREATOR_PLAN_STATUS).not.toMatch(/your plan|your current plan|slots? (left|remaining|used)/i);
});

test('server rejections are worded from the real code and details', () => {
  expect(rejectionMessage('CONFLICT', 'Project slug taken').reason).toBe('conflict');
  const quota = rejectionMessage('QUOTA_EXCEEDED', 'Active owned project limit reached', { used: 3, max: 3 });
  expect(quota.reason).toBe('quota');
  expect(quota.message).toContain('3 active owned projects');
  expect(quota.message).toContain('already own 3');
  const single = rejectionMessage('QUOTA_EXCEEDED', 'limit', { used: 1, max: 1 });
  expect(single.message).toContain('1 active owned project per account');
  expect(rejectionMessage('QUOTA_EXCEEDED', 'limit').message).not.toContain('undefined');
  expect(rejectionMessage('INVALID_INPUT', 'Bad').message).toBe('Bad');
});

test('the owned-project quota is not presented as the creator plan and offers no archive action', () => {
  for (const details of [{ used: 3, max: 3 }, {}]) {
    const { message } = rejectionMessage('QUOTA_EXCEEDED', 'limit', details);
    expect(message).toMatch(/not the upcoming creator plan/);
    expect(message).not.toMatch(/archive/i);
    expect(message).not.toMatch(/\$|published campaign/);
  }
});
