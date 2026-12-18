import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

async function signInHere(page: Page) {
  await page.locator('input[name=email]').fill('bob@local.test');
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

const signInWith = (destination: string) =>
  new RegExp(`/auth/sign-in\\?next=${encodeURIComponent(destination).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

for (const viewport of viewports) {
  test.describe(`signing in returns to the page you asked for (${viewport.name})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('profile settings', async ({ page }) => {
      await page.goto('/me/settings');
      await expect(page).toHaveURL(signInWith('/me/settings'));
      await signInHere(page);
      await expect(page).toHaveURL(/\/me\/settings$/);
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'GitHub account' })).toBeVisible();
    });

    test('review', async ({ page }) => {
      await page.goto('/review');
      await page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page);
      await expect(page).toHaveURL(/\/review$/);
      await expect(page.getByRole('main')).not.toContainText('Sign in to review');
    });

    test('review, starting from sign-up', async ({ page }) => {
      await page.goto(`/auth/sign-up?next=${encodeURIComponent('/review')}`);
      await page.getByRole('link', { name: 'Use a review account' }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page);
      await expect(page).toHaveURL(/\/review$/);
    });

    test('a selected quest is still the return', async ({ page }) => {
      await page.goto('/projects/neon-colony/quests');
      const quest = await page
        .locator('a[href^="/projects/neon-colony/quests/"]:not([href$="/new"])')
        .first()
        .getAttribute('href');
      expect(quest).toMatch(/^\/projects\/neon-colony\/quests\/[a-zA-Z0-9_-]+$/);
      await page.goto(`/auth/sign-in?next=${encodeURIComponent(quest!)}`);
      await signInHere(page);
      await expect(page).toHaveURL(new RegExp(`${quest!}$`));
    });

    test('an unlisted destination falls back to Home', async ({ page }) => {
      await page.goto(`/auth/sign-in?next=${encodeURIComponent('/me/settings/extra')}`);
      await signInHere(page);
      await expect(page).toHaveURL(/\/me$/);
    });
  });
}
