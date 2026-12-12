import { expect, test } from '@playwright/test';

test('landing and the project list render', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Agents welcome. Slop isn’t.' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: /we built the bouncer/i }),
  ).toBeVisible();
  const findQuest = page.getByRole('link', { name: 'Find a quest', exact: true }).first();
  await expect(findQuest).toHaveAttribute('href', '/quests?open=1');
  await findQuest.click();
  await expect(page.getByRole('link', { name: 'Ready to claim', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  const primary = page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Quests', exact: true });
  await expect(primary).toHaveAttribute('aria-current', 'page');
  await expect(primary).toHaveAttribute('href', '/quests?open=1');
  await page.getByRole('link', { name: 'All open', exact: true }).click();
  await expect(page).toHaveURL(/\/quests$/);
  await expect(primary).toHaveAttribute('aria-current', 'page');
  await page.goto('/projects');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Projects', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Neon Colony' })).toBeVisible();
});

test('project discovery keeps a second project and the work links in reach on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/projects');
  await page.evaluate(() => document.fonts.ready);
  const cards = page.locator('#campaigns article');
  await expect(cards.first().getByRole('link', { name: /View quests for/ })).toBeInViewport({
    ratio: 1,
  });
  await expect(cards.nth(1).getByRole('heading', { level: 3 })).toBeInViewport({ ratio: 1 });
  const menu = page.getByRole('region', { name: 'Filter projects' }).locator('summary');
  await menu.press('Enter');
  const all = page.getByRole('link', { name: 'All projects', exact: true });
  await expect(all).toBeVisible();
  // The open filter panel stays on screen when sorting moves alongside the trigger.
  await page.setViewportSize({ width: 681, height: 844 });
  await expect(all).toBeInViewport({ ratio: 1 });
  await all.press('Escape');
  await expect(menu).toBeFocused();
  const first = cards.first();
  await expect(first).toContainText('No linked PRs');
  await first.getByRole('heading', { level: 3 }).getByRole('link').press('Enter');
  await expect(page.locator('#linked-pull-requests')).toContainText('No linked PRs');
});

test('projects retain the server search field and focus while the app loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route('**/_next/static/**/*.js', async (route) => {
    await paused;
    await route.continue();
  });
  try {
    await page.goto('/projects', { waitUntil: 'commit' });
    const input = page.getByRole('searchbox', { name: 'Find a project' });
    await input.fill('Neon');
    const field = await input.evaluateHandle((el) => el);
    resume();
    await page.waitForLoadState('networkidle');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Neon');
    expect(await field.evaluate((el) => el === document.getElementById('explore-q'))).toBe(true);
    await input.press('Enter');
    await expect(page.locator('#campaigns article')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Neon Colony' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    resume();
  }
});

test('the server-rendered quest board keeps a search typed while loading', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route('**/_next/static/**/*.js', async (route) => {
    await paused;
    await route.continue();
  });
  try {
    await page.goto('/quests', { waitUntil: 'commit' });
    const field = page.getByRole('searchbox', { name: 'Search quests' });
    await field.fill('reef');
    const initial = await field.evaluateHandle((input) => input);
    resume();
    await page.waitForLoadState('networkidle');
    const filters = page.getByText('Filters', { exact: true });
    await filters.click();
    await page.keyboard.press('Escape');
    await expect(filters).toBeFocused();
    await expect(field).toHaveValue('reef');
    expect(await initial.evaluate((input) => input === document.getElementById('quest-q'))).toBe(
      true,
    );
    expect(errors).toEqual([]);
  } finally {
    resume();
  }
});

test('the example Gauntlet distinguishes a failed fence, a warning and unfinished CI', async ({
  page,
}) => {
  await page.goto('/how-it-works');
  const example = page.getByRole('region', { name: 'Example pull request' });
  const result = example.getByRole('status');
  await expect(result).toContainText('Bounced');
  await expect(result).toContainText('src/player/theme.css');
  await example.getByRole('button', { name: 'In scope' }).click();
  await expect(result).toContainText('Ready for review');
  await example.getByRole('button', { name: 'Over budget' }).press('Enter');
  await expect(result).toContainText('Ready for review');
  await expect(result).toContainText('Size justification');
  await example.getByRole('button', { name: 'CI running' }).click();
  await expect(result).toContainText('Waiting for CI');
  await example.getByRole('button', { name: 'Extra file' }).click();
  await expect(result).toContainText('Bounced');
  await expect(page).toHaveURL(/\/how-it-works$/);
});

test('private project is not listed', async ({ page }) => {
  await page.goto('/projects');
  await expect(page.getByText('Project Aster')).toHaveCount(0);
});

/**
 * The records of a Next stream: `id:payload\n`, except text records, `id:T<byte length>,payload`.
 * They arrive in whatever order they resolve, so they are sorted by id. Records sharing an id
 * keep their order, and nothing inside a record moves.
 */
function records(stream: string) {
  const bytes = Buffer.from(stream);
  const found: { id: string; text: string }[] = [];
  for (let start = 0, end = 0; start < bytes.length; start = end) {
    const colon = bytes.indexOf(':', start);
    if (bytes.toString('utf8', colon + 1, colon + 2) === 'T') {
      const comma = bytes.indexOf(',', colon);
      end = comma + 1 + Number.parseInt(bytes.toString('utf8', colon + 2, comma), 16);
    } else {
      end = bytes.indexOf('\n', colon) + 1 || bytes.length;
    }
    found.push({
      id: bytes.toString('utf8', start, colon),
      text: bytes.toString('utf8', start, end),
    });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id)).map((record) => record.text);
}

/**
 * Everything a response says, apart from how Next cut its stream into scripts. The requested slug
 * is echoed back in routing data: it is the visitor's own input, so only that echo is replaced.
 */
function sent(body: string, slug: string) {
  const echo = (text: string) => text.replaceAll(slug, 'requested-project');
  const chunk = /<script>self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)<\/script>/g;
  const stream = [...body.matchAll(chunk)].map((match) => JSON.parse(match[1]!) as string).join('');
  return { page: echo(body.replace(chunk, '')), stream: records(stream).map(echo) };
}

for (const [name, privatePath, missingPath, missingSlug] of [
  ['project', '/p/project-aster', '/p/does-not-exist', 'does-not-exist'],
  [
    'project settings',
    '/projects/project-aster/settings',
    '/projects/does-not-exist/settings',
    'does-not-exist',
  ],
  [
    'old chat link',
    '/p/project-aster/channels/chn_secret',
    '/p/no-such-project/channels/chn_secret',
    'no-such-project',
  ],
] as const) {
  test(`anonymous private and missing ${name} are the same 404`, async ({ request }) => {
    const hidden = await request.get(privatePath);
    const missing = await request.get(missingPath);
    expect(hidden.status()).toBe(404);
    expect(missing.status()).toBe(404);
    // Both reached a page of the project they named, the old links through their redirects.
    const page = privatePath.endsWith('/settings') ? '/settings' : '';
    expect(new URL(hidden.url()).pathname).toBe(`/projects/project-aster${page}`);
    expect(new URL(missing.url()).pathname).toBe(`/projects/${missingSlug}${page}`);
    const body = await hidden.text();
    expect(sent(body, 'project-aster')).toEqual(sent(await missing.text(), missingSlug));
    expect(body).not.toContain('Project Aster');
  });
}

test('home sends security headers', async ({ request }) => {
  const res = await request.get('/');
  expect(res.ok()).toBeTruthy();
  const csp = res.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(res.headers()['x-frame-options']).toBe('DENY');
  expect(res.headers()['permissions-policy']).toContain('camera=()');
});
