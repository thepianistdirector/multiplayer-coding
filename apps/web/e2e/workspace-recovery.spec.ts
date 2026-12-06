import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('/auth/sign-in');
  await page.locator('input[name=email]').fill('bob@local.test');
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('a lost organization creation response recovers the existing organization and its Home entry', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/app/organizations/new');
  const slug = `qa-recovery-${Date.now()}`;
  await page.locator('input[name=name]').fill('Recovery team');
  await page.locator('input[name=slug]').fill(slug);
  let committed = false;
  await page.route('**/app/organizations/new', async (route) => {
    if (route.request().method() !== 'POST' || committed) return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(303);
    expect(response.headers()['x-action-redirect']).toContain(`/o/${slug}`);
    committed = true;
    await route.abort('connectionfailed');
  });
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(page.locator('main [role=alert]')).toContainText('may have been created');
  await expect(page.locator('input[name=slug]')).toHaveValue(slug);
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(page.locator('main [role=alert]')).toContainText(
    'An organization you own already uses this address',
  );
  await expect(page.locator('main [role=alert]')).not.toContainText('Nothing was created');
  await page.getByRole('link', { name: 'Open Recovery team', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`));
  await page.goto('/app');
  await expect(page.locator(`main a[href="/o/${slug}"]`)).toBeVisible();
  await expect(page.locator('aside a[href="/u/bob"]')).toBeVisible();
});

test('editing a confirmed profile hides the saved status', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/settings/profile');
  const name = `QA confirmed ${Date.now()}`;
  await page.locator('input[name=displayName]').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#profile-status')).toContainText('Saved');
  await page.locator('input[name=displayName]').fill(`${name} unsaved`);
  await expect(page.locator('#profile-status')).not.toContainText('Saved');
  await page.reload();
  await expect(page.locator('input[name=displayName]')).toHaveValue(name);
});

test('both mobile menus close before keyboard focus leaves their panels', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/p/neon-colony');
  for (const selector of ['details:has(> summary[aria-label="Menu"])', 'details.td-seg-details']) {
    const menu = page.locator(selector).first();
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
  }
});

test('controlled drafts retain text entered before hydration and after the next edit', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto('/app/organizations/new');
  const slug = `qa-hydration-${Date.now()}`;
  await page.locator('input[name=name]').fill('Hydration team');
  await page.locator('input[name=slug]').fill(slug);
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`));

  await page.goto('/p/neon-colony/tasks');
  const taskHref = await page.locator('main a[href*="/tasks/tsk_"]').first().getAttribute('href');
  expect(taskHref).toBeTruthy();

  const cases: {
    path: string;
    fields: [string, string][];
    after?: [string, string][];
    next: (page: Page) => Promise<unknown>;
  }[] = [
    {
      path: '/p/neon-colony/proposals/new',
      fields: [
        ['input[name=title]', 'Early title'],
        ['textarea[name=body]', 'Early proposal body'],
      ],
      next: (p) => p.getByRole('radio', { name: /Compare options/ }).check(),
    },
    {
      path: '/app/organizations/new',
      fields: [
        ['input[name=name]', 'Early team'],
        ['input[name=slug]', 'early-custom-slug'],
      ],
      after: [
        ['input[name=name]', 'Early team!'],
        ['input[name=slug]', 'early-custom-slug'],
      ],
      next: async (p) => {
        await p.locator('input[name=name]').press('End');
        await p.locator('input[name=name]').press('!');
      },
    },
    {
      path: `${taskHref}/edit`,
      fields: [
        ['input[name=title]', 'Early revised title'],
        ['textarea[name=goal]', 'Early revised goal'],
      ],
      next: (p) => p.getByRole('button', { name: 'Add criterion', exact: true }).click(),
    },
    {
      path: '/p/neon-colony/tasks/new',
      fields: [
        ['input[name=title]', 'Early new title'],
        ['textarea[name=goal]', 'Early new goal'],
      ],
      next: (p) => p.locator('textarea[name=body]').fill('Another field'),
    },
    {
      path: '/p/neon-colony/story',
      fields: [['textarea[name=descriptionMarkdown]', 'Early project story']],
      next: (p) => p.getByRole('button', { name: 'Add section', exact: true }).click(),
    },
    {
      path: '/app/settings/profile',
      fields: [
        ['input[name=displayName]', 'Early name'],
        ['textarea[name=bio]', 'Early biography'],
      ],
      next: (p) => p.getByRole('button', { name: 'Add', exact: true }).first().click(),
    },
    {
      path: `/o/${slug}/settings`,
      fields: [
        ['input[name=name]', 'Early organization'],
        ['textarea[name=description]', 'Early description'],
      ],
      next: (p) => p.locator('input[name=websiteUrl]').fill('https://example.com'),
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
