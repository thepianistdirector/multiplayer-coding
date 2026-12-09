import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findGuideSection, GUIDE_SECTIONS } from '../components/tanduna/GuideContent';

const section = findGuideSection('your-first-hour')!;
const appDir = new URL('../app/', import.meta.url);

/** The route file that serves an internal link, so a renamed page breaks this test. */
function routeExists(href: string): boolean {
  const path = href.replace(/^\//, '');
  return ['page.tsx', 'page.ts'].some((file) => existsSync(new URL(`${path ? `${path}/` : ''}${file}`, appDir))) ||
    (path.startsWith('guide/') && findGuideSection(path.slice('guide/'.length)) !== undefined);
}

describe('first-hour guide', () => {
  it('is the first guide and walks from sign-up to a merged pull request', () => {
    expect(GUIDE_SECTIONS[0]?.slug).toBe('your-first-hour');
    expect(section.steps[0]?.action?.href).toBe('/auth/sign-up');
    expect(section.steps.map((step) => step.title)).toContain('Read the Gauntlet check');
    expect(section.steps.at(-1)?.body).toContain('Record on your public profile');
  });

  it('names the page, button or command in every step', () => {
    const named = /Create your Tanduna account|Profile settings|Copy setup for my agent|quest board|Claim this quest|Download Markdown brief|proof commands|quest\/<quest ID>|Tanduna Gauntlet|on GitHub/;
    for (const step of section.steps) expect(`${step.title} ${step.body}`).toMatch(named);
  });

  it('links only to pages that exist, including the agent setup', () => {
    const hrefs = section.steps.flatMap((step) => (step.action ? [step.action.href] : []));
    expect(hrefs).toContain('/guide/connect-through-mcp');
    for (const href of hrefs) expect(routeExists(href), href).toBe(true);
  });

  it('keeps to plain words', () => {
    const text = [section.lede, ...section.steps.map((step) => step.body)].join(' ');
    expect(text).not.toMatch(/\b(leverage|seamless|unlock|empower|journey|robust|utilize)\b/i);
  });
});
