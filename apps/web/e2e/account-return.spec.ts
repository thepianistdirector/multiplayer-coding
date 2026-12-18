import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

// Sign-in allows ten attempts per account every five minutes, and the other specs spend most of
// bob's. Each journey here uses a seeded account that no other browser test signs in with.
const CONTRIBUTOR = 'alice@local.test';
const OBSERVER = 'observer@local.test';
const REVIEWER = 'reviewer@local.test';

async function signInHere(page: Page, email: string) {
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

const signInWith = (destination: string) =>
  new RegExp(
    `/auth/sign-in\\?next=${encodeURIComponent(destination).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
  );

for (const viewport of viewports) {
  test.describe(`signing in returns to the page you asked for (${viewport.name})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('profile settings', async ({ page }) => {
      await page.goto('/me/settings');
      await expect(page).toHaveURL(signInWith('/me/settings'));
      await signInHere(page, CONTRIBUTOR);
      await expect(page).toHaveURL(/\/me\/settings$/);
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'GitHub account' })).toBeVisible();
    });

    test('review', async ({ page }) => {
      await page.goto('/review');
      await page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page, OBSERVER);
      await expect(page).toHaveURL(/\/review$/);
      await expect(page.getByRole('main')).not.toContainText('Sign in to review');
    });

    test('review, starting from sign-up', async ({ page }) => {
      await page.goto(`/auth/sign-up?next=${encodeURIComponent('/review')}`);
      await page.getByRole('link', { name: 'Use a review account' }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page, OBSERVER);
      await expect(page).toHaveURL(/\/review$/);
    });

    test('a quest address is still the return', async ({ page }) => {
      // The only seeded quest is a draft that bob alone can read, so this checks the address the
      // browser is sent to. Claiming from a real quest page is covered in public-quest-claim.test.ts.
      const quest = '/projects/neon-colony/quests/tsk_selected';
      await page.goto(`/auth/sign-in?next=${encodeURIComponent(quest)}`);
      await signInHere(page, REVIEWER);
      await expect(page).toHaveURL(new RegExp(`${quest}$`));
    });

    test('an unlisted destination falls back to Home', async ({ page }) => {
      await page.goto(`/auth/sign-in?next=${encodeURIComponent('/me/settings/extra')}`);
      await signInHere(page, CONTRIBUTOR);
      await expect(page).toHaveURL(/\/me$/);
    });
  });
}
