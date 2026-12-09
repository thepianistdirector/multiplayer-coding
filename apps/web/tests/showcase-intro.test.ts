import { describe, expect, it } from 'vitest';
import { SHOWCASE_INTRO_MAX, showcaseIntro } from '../lib/campaign-discovery';

// The poll body the production landing showed on 2026-12-09, as saved (Markdown list included).
const LIVE_BODY = [
  'Quality review of the published Q1 quarter plan (tpub_377d2ed9ab16ea4cf2493bde082d212e). The owner asked for fewer, bigger, user-visible quests with no double counting and no padding. What changes:',
  '- 32 of the 55 published quests are merged into 15 larger quests (two or three closely related steps each, sized honestly with the line budget as a target).',
  '- 16 quests move unchanged in substance into this plan so their dependencies point at the merged quests.',
  '',
  'Result: 42 quests in six two-week waves (Dec 8 to Mar 1) ending in release 0.6.',
].join('\n');

describe('showcaseIntro', () => {
  it('keeps the first paragraph, drops record IDs and ends on a whole sentence', () => {
    const intro = showcaseIntro(LIVE_BODY);
    expect(intro).toBe(
      'Quality review of the published Q1 quarter plan. The owner asked for fewer, bigger, user-visible quests with no double counting and no padding.',
    );
  });

  it('returns a short body as written, in reading text', () => {
    expect(showcaseIntro('Should we ship **dark mode** first?')).toBe('Should we ship dark mode first?');
    expect(showcaseIntro('  \n\n')).toBe('');
  });

  it('reads past a heading line and an ID-only paragraph', () => {
    expect(showcaseIntro('# Roadmap\nShould we fund storage?')).toBe('Should we fund storage?');
    expect(showcaseIntro('(tpub_377d2ed9ab16ea4cf2493bde082d212e)\n\nShould we fund storage?')).toBe('Should we fund storage?');
  });

  it('keeps a sentence that ends exactly at the limit', () => {
    const first = `${'A'.repeat(98)}.`;
    const second = ` ${'B'.repeat(SHOWCASE_INTRO_MAX - first.length - 2)}.`;
    expect((first + second).length).toBe(SHOWCASE_INTRO_MAX);
    expect(showcaseIntro(`${first}${second} More text follows here.`)).toBe(first + second);
  });

  it('cuts one long sentence at a word with an ellipsis', () => {
    const intro = showcaseIntro(`${'word '.repeat(80)}end.`);
    expect(intro.endsWith('word…')).toBe(true);
    expect([...intro].length).toBeLessThanOrEqual(SHOWCASE_INTRO_MAX + 1);
  });

  it('never ends the intro after e.g. or i.e.', () => {
    const intro = showcaseIntro(`Should we prioritize storage (e.g. GitHub artifacts) ${'and more '.repeat(25)}first? Yes.`);
    expect(intro).not.toMatch(/e\.g\.$/);
    expect(intro.endsWith('…')).toBe(true);
  });
});
