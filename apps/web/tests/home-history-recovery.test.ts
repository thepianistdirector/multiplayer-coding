import { describe, expect, it } from 'vitest';
import { shouldReloadHomeHistory } from '../components/tanduna/HomeHistoryRecovery';

const origin = 'https://tanduna.test';
describe('ordinary Home history recovery', () => {
  it('recovers a history return to Home from Explore or a public project', () => {
    expect(shouldReloadHomeHistory(`${origin}/explore`, `${origin}/app`)).toBe(true);
    expect(shouldReloadHomeHistory(`${origin}/projects/commonwild`, `${origin}/app?view=saved#followed-projects-title`)).toBe(true);
  });
  it('leaves all other history destinations alone', () => {
    for (const next of ['/explore', '/projects/commonwild', '/app/inbox', '/app/projects/new', '/application']) {
      expect(shouldReloadHomeHistory(`${origin}/app`, origin + next)).toBe(false);
    }
  });
  it('preserves Home fragment-only navigation while recovering changed query entries', () => {
    expect(shouldReloadHomeHistory(`${origin}/app`, `${origin}/app#inbox-title`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/app#inbox-title`, `${origin}/app#followed-projects-title`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/app#inbox-title`, `${origin}/app`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/app?view=one`, `${origin}/app?view=two#inbox-title`)).toBe(true);
    expect(shouldReloadHomeHistory(`${origin}/app`, `${origin}/app`)).toBe(true);
  });
});
