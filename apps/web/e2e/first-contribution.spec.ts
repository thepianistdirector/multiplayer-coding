import { expect, test, type Page } from '@playwright/test';

// Sign-in allows ten attempts per account every five minutes, counted over the whole suite.
// alice owns Pixel Commons; the reviewer belongs to another project and has to join this one.
// account-return.spec.ts signs in with both as well (alice four times, the reviewer twice), so
// with the one and two sign-ins here they end at five and four. The other specs spend eight of
// bob's. No other browser test touches Pixel Commons, a claim or the reviewer's Home.
const MAINTAINER = 'alice@local.test';
const CONTRIBUTOR = 'reviewer@local.test';
const TITLE = 'Paint the first shared tile';

async function signInHere(page: Page, email: string) {
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

test.describe('a first contribution, from the board to a claim and back', () => {
  // One published quest is claimed and released in turn, so the two widths cannot overlap.
  test.describe.configure({ mode: 'serial' });
  let questPath = '';

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    await page.goto('/auth/sign-in');
    await signInHere(page, MAINTAINER);
    await expect(page).toHaveURL(/\/me$/);
    await page.goto('/projects/pixel-commons/quests/new');
    await page.waitForLoadState('networkidle');
    await page.locator('#task-create-title').fill(TITLE);
    await page
      .locator('#task-create-goal')
      .fill('Visitors see one painted tile on the shared canvas.');
    await page.locator('#task-create-body').fill('Paint one tile and store it.');
    await page
      .locator('#task-create-acceptanceCriteria')
      .fill('The tile is still there after a reload');
    await page.getByRole('button', { name: 'Publish quest' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Published.' })).toBeVisible();
    questPath = new URL(page.url()).pathname;
    expect(questPath).toMatch(/^\/projects\/pixel-commons\/quests\/tsk_[a-zA-Z0-9_-]+$/);
    await page.close();
  });

  for (const [run, viewport] of viewports.entries()) {
    test(`a new contributor finds, claims and releases a quest (${viewport.name})`, async ({
      page,
    }) => {
      // Releasing keeps the membership, so only the first run has to join.
      const claimLabel = run === 0 ? 'Join the project and claim' : 'Claim this quest';
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      // Signed out: the board lists the quest and its page says what claiming needs.
      await page.goto(`/quests?q=${encodeURIComponent(TITLE)}`);
      await page.locator(`h2 a[href="${questPath}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${questPath}$`));
      await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
      const signIn = page.getByRole('link', { name: 'Sign in to claim it' });
      await expect(signIn).toBeInViewport({ ratio: 1 });
      await expect(signIn).toHaveAttribute(
        'href',
        `/auth/sign-in?next=${encodeURIComponent(questPath)}`,
      );

      // Signing in comes back to the same quest, which is still unclaimed.
      await signIn.click();
      await signInHere(page, CONTRIBUTOR);
      await expect(page).toHaveURL(new RegExp(`${questPath}$`));
      const claim = page.getByRole('button', { name: claimLabel, exact: true });
      await expect(claim).toBeInViewport({ ratio: 1 });

      // Claiming joins the project and says what to do next.
      await claim.click();
      await expect(page.getByRole('status').filter({ hasText: 'Claimed.' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Copy for my agent' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'download it', exact: true })).toHaveAttribute(
        'href',
        /brief/,
      );

      // Home lists the claim, and it leads back to the quest.
      await page.goto('/me');
      const mine = page
        .getByRole('region', { name: 'Your quests' })
        .getByRole('link', { name: TITLE });
      await expect(mine).toHaveAttribute('href', questPath);

      // Giving it back returns the quest to the board for the next person.
      await page.goto(questPath);
      await page.getByRole('button', { name: 'Release this quest' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Released.' })).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Claim this quest', exact: true }),
      ).toBeVisible();
      await page.goto('/me');
      await expect(page.getByText('You hold no open quest.')).toBeVisible();
    });
  }
});
