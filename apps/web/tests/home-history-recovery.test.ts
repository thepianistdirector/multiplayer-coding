import { describe, expect, it } from 'vitest';
import { shouldReloadHomeHistory } from '../components/tanduna/HomeHistoryRecovery';

const origin = 'https://tanduna.test';
describe('ordinary Home history recovery', () => {
  it('recovers a history return to Home from Explore or a public project', () => {
    expect(shouldReloadHomeHistory(`${origin}/explore`, `${origin}/me`)).toBe(true);
    expect(shouldReloadHomeHistory(`${origin}/projects/commonwild`, `${origin}/me?view=saved#followed-projects-title`)).toBe(true);
  });
  it('leaves all other history destinations alone', () => {
    for (const next of ['/explore', '/projects/commonwild', '/me/inbox', '/new', '/application']) {
      expect(shouldReloadHomeHistory(`${origin}/me`, origin + next)).toBe(false);
    }
  });
  it('preserves Home fragment-only navigation while recovering changed query entries', () => {
    expect(shouldReloadHomeHistory(`${origin}/me`, `${origin}/me#inbox-title`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/me#inbox-title`, `${origin}/me#followed-projects-title`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/me#inbox-title`, `${origin}/me`)).toBe(false);
    expect(shouldReloadHomeHistory(`${origin}/me?view=one`, `${origin}/me?view=two#inbox-title`)).toBe(true);
    expect(shouldReloadHomeHistory(`${origin}/me`, `${origin}/me`)).toBe(true);
  });
});
