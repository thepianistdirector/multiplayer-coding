import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('/auth/sign-in');
  await page.locator('input[name=email]').fill('bob@local.test');
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/me$/);
  const profile = page.getByRole('link', { name: 'Your profile, @bob' });
  await expect(profile).toBeVisible();
  await expect(profile).toHaveAttribute('href', '/u/bob');
}

test('editing a confirmed profile hides the saved status', async ({ page }) => {
  await signIn(page);
  await page.goto('/me/settings');
  const name = `QA confirmed ${Date.now()}`;
  await page.locator('input[name=displayName]').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#profile-status')).toContainText('Saved');
  await page.locator('input[name=displayName]').fill(`${name} unsaved`);
  await expect(page.locator('#profile-status')).not.toContainText('Saved');
  await page.reload();
  await expect(page.locator('input[name=displayName]')).toHaveValue(name);
});

test('the GitHub link from a quest targets a keyboard-accessible heading', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/me/settings#github-account-title');
  const target = page.getByRole('heading', { name: 'GitHub account' });
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport({ ratio: 1 });
});

test('a fresh project starts at the repository and still shows a restored draft', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/new');
  await expect(page.getByRole('heading', { name: /Step 1: Repository/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create project' })).toBeDisabled();
  const name = page.locator('input[name="name"]');
  await expect(name).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add images' })).toBeHidden();

  // Restore a local draft while GitHub still has no confirmed repository.
  const key = 'tanduna:new-project:usr_bob:v1';
  await expect.poll(() => page.evaluate((k) => !!sessionStorage.getItem(k), key)).toBe(true);
  await page.evaluate((k) => {
    const draft = JSON.parse(sessionStorage.getItem(k)!);
    draft.values.name = 'Sky atlas';
    sessionStorage.setItem(k, JSON.stringify(draft));
  }, key);
  await page.reload();
  await expect(name).toBeVisible();
  await expect(name).toHaveValue('Sky atlas');
  await expect(name).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Create project' })).toBeDisabled();

  await page.goto('/new?attempt=');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'This form could not be reopened',
  );
  await expect(page.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/me');
  await expect(name).toHaveCount(0);
});

test('the mobile menu closes before keyboard focus leaves its panel', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/projects/neon-colony/quests');
  const menu = page.locator('details:has(> summary[aria-label="Menu"])');
  const summary = menu.locator(':scope > summary');
  await summary.click();
  const links = menu.locator(':scope > .td-menu-panel').getByRole('link');
  await links.last().focus();
  await page.keyboard.press('Tab');
  await expect(menu).not.toHaveAttribute('open');
  await summary.click();
  await links.first().focus();
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('open');
  await expect(summary).toBeFocused();
});

test('agent setup keeps local commands separate and offers manual copy', async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });
  await page.goto('/docs/connect-through-mcp');
  const main = page.getByRole('main');
  await expect(main).toContainText('Your agent needs its own connection.');
  const cloud = main.getByRole('radio', { name: 'Codex Cloud' });
  const codex = main.getByRole('button', { name: 'Copy Codex commands' });
  const claude = main.getByRole('button', { name: 'Copy Claude Code command' });
  await expect(cloud).toBeChecked();
  await expect(codex).toBeHidden();
  await expect(claude).toBeHidden();
  await cloud.press('ArrowRight');
  await expect(codex).toBeVisible();
  await expect(claude).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(claude).toBeVisible();
  await expect(codex).toBeHidden();
  await main.getByRole('button', { name: 'Copy read-only check' }).press('Enter');
  const copy = main.getByLabel('Select and copy the text');
  await expect(copy).toBeFocused();
  await expect(copy).toHaveValue(/tanduna\.projects\.search.*No writes/);
  await expect(copy).not.toHaveValue(/mcp add|quests\.claim/);
});

test('roadmap validation puts the next edit into the missing field', async ({ page }) => {
  await signIn(page);
  await page.goto('/projects/neon-colony/settings/roadmap');
  await page.locator('textarea[name=vision]').fill('Make the night sky easy to explore.');
  await page.getByRole('button', { name: 'Add quarter', exact: true }).click();
  const label = page.getByLabel('Quarter label', { exact: true });
  await label.fill('Q1');
  await page.getByRole('button', { name: 'Preview roadmap', exact: true }).press('Enter');
  const theme = page.getByLabel('Theme', { exact: true });
  await expect(theme).toBeFocused();
  await page.keyboard.type('Offline maps');
  await expect(label).toHaveValue('Q1');
  await expect(theme).toHaveValue('Offline maps');
  await page.getByRole('button', { name: 'Preview roadmap', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save roadmap', exact: true })).toBeEnabled();
  await expect(page.getByRole('main')).toContainText('Offline maps');
});

test('controlled drafts retain text entered before hydration and after the next edit', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto('/projects/neon-colony/quests');
  const taskHref = await page.locator('main a[href*="/quests/tsk_"]').first().getAttribute('href');
  expect(taskHref).toBeTruthy();

  const cases: {
    path: string;
    fields: [string, string][];
    after?: [string, string][];
    next: (page: Page) => Promise<unknown>;
  }[] = [
    {
      path: `${taskHref}/edit`,
      fields: [
        ['input[name=title]', 'Early revised title'],
        ['textarea[name=goal]', 'Early revised goal'],
      ],
      next: (p) => p.getByRole('button', { name: 'Add criterion', exact: true }).click(),
    },
    {
      path: '/projects/neon-colony/quests/new',
      fields: [
        ['input[name=title]', 'Early new title'],
        ['textarea[name=goal]', 'Early new goal'],
      ],
      next: (p) => p.locator('textarea[name=body]').fill('Another field'),
    },
    {
      path: '/projects/neon-colony/settings/roadmap',
      fields: [['textarea[name=vision]', 'A new vision entered before hydration']],
      next: (p) => p.getByRole('button', { name: 'Add horizon', exact: true }).click(),
    },
    {
      path: '/projects/neon-colony/settings/story',
      fields: [['textarea[name=descriptionMarkdown]', 'Early project story']],
      next: (p) => p.getByRole('button', { name: 'Add section', exact: true }).click(),
    },
    {
      path: '/me/settings',
      fields: [
        ['input[name=displayName]', 'Early name'],
        ['textarea[name=bio]', 'Early biography'],
      ],
      next: (p) => p.getByRole('button', { name: 'Add skill', exact: true }).click(),
    },
  ];
  for (const width of [1280, 390, 320]) {
    for (const item of cases) {
      const draftPage = await context.newPage();
      await draftPage.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      draftPage.on('pageerror', (error) => errors.push(error.message));
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await draftPage.route('**/_next/static/**/*.js', async (route) => {
        await gate;
        await route.continue();
      });
      try {
        await draftPage.goto(item.path, { waitUntil: 'commit' });
        for (const [selector, value] of item.fields) await draftPage.locator(selector).fill(value);
        release();
        await draftPage.waitForLoadState('networkidle');
        for (const [selector, value] of item.fields)
          await expect(draftPage.locator(selector)).toHaveValue(value);
        await item.next(draftPage);
        for (const [selector, value] of item.after ?? item.fields)
          await expect(draftPage.locator(selector)).toHaveValue(value);
        expect(errors).toEqual([]);
      } finally {
        release();
        await draftPage.close();
      }
    }
  }
});
