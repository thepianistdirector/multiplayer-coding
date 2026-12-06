import { expect, test, type Page } from '@playwright/test';

const slug = process.env.NEEDS_E2E_SLUG ?? 'neon-colony';
const path = `/p/${slug}/needs`;
const editor = (page: Page) => page.getByRole('region', { name: /Publish a need|Edit need/ });
let signedInCookies: Awaited<ReturnType<ReturnType<Page['context']>['cookies']>> | undefined;
async function signIn(page: Page) {
  if (signedInCookies) {
    await page.context().addCookies(signedInCookies);
    await page.goto(`${path}?status=all`);
    return;
  }
  await page.goto('/auth/sign-in');
  await page
    .getByLabel('Email', { exact: true })
    .fill(process.env.NEEDS_E2E_EMAIL ?? 'bob@local.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.NEEDS_E2E_PASSWORD ?? 'password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  signedInCookies = await page.context().cookies();
  await page.goto(`${path}?status=all`);
}
async function publish(page: Page, summary: string) {
  await page.getByLabel('Summary', { exact: true }).fill(summary);
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('status')).toContainText('Saved and confirmed');
  const row = page.locator('[data-need-id]').filter({ hasText: summary }).first();
  await expect(row).toBeVisible();
  return (await row.getAttribute('data-need-id'))!;
}

test('native entries survive delayed hydration and cannot submit a draft into the URL', async ({
  page,
  context,
}) => {
  await signIn(page);
  const draft = await context.newPage();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await draft.route('**/_next/static/**/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await draft.goto(path, { waitUntil: 'commit' });
    await draft.getByLabel('Summary', { exact: true }).fill('Early private draft');
    await draft.getByLabel('Destination link', { exact: true }).fill('');
    await expect(draft.getByRole('button', { name: 'Publish need', exact: true })).toBeDisabled();
    await draft.getByLabel('Destination link', { exact: true }).press('Enter');
    expect(new URL(draft.url()).search).toBe('');
    await expect(draft.getByLabel('Summary', { exact: true })).toHaveValue('Early private draft');
    release();
    await draft.waitForLoadState('networkidle');
    await expect(draft.getByRole('button', { name: 'Publish need', exact: true })).toBeEnabled();
    await expect(draft.getByLabel('Summary', { exact: true })).toHaveValue('Early private draft');
    await draft.getByLabel('Skills', { exact: true }).fill('TypeScript');
    await expect(draft.getByLabel('Summary', { exact: true })).toHaveValue('Early private draft');
  } finally {
    release();
    await draft.close();
  }
});

test('an invalid retry releases an unsaved creation and retains the corrected draft', async ({
  page,
}) => {
  await signIn(page);
  await page.getByLabel('Summary', { exact: true }).fill('   ');
  let dropped = false;
  await page.route(`**${path}*`, async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue();
    dropped = true;
    await route.fetch();
    await route.abort('connectionfailed');
  });
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('response was lost');
  await page.getByRole('button', { name: 'Check saved state', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('not saved');
  const summary = `Corrected need ${Date.now()}`;
  await page.getByLabel('Summary', { exact: true }).fill(summary);
  await page.getByRole('button', { name: 'Retry original attempt', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('Enter a summary');
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(summary);
  await expect(page.getByRole('button', { name: 'Publish need', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Start a new need', exact: true })).toBeEnabled();
  await publish(page, summary);
});

test('lost creation response checks without writing and retries exactly one original creation', async ({
  page,
}) => {
  await signIn(page);
  const summary = `Lost response need ${Date.now()}`;
  await page.getByLabel('Summary', { exact: true }).fill(summary);
  const requests: string[] = [];
  await page.route(`**${path}*`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    requests.push(route.request().postData()!);
    if (requests.length !== 1) return route.continue();
    await route.fetch();
    await route.abort('connectionfailed');
  });
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('response was lost');
  await page.getByLabel('Summary', { exact: true }).fill('Later unsaved entries');
  await page.getByRole('button', { name: 'Check saved state', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Saved version comparison' })).toContainText(
    summary,
  );
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('Later unsaved entries');
  await page.getByRole('button', { name: 'Retry original attempt', exact: true }).click();
  await expect(editor(page).getByRole('status')).toContainText('Saved and confirmed');
  expect(requests).toHaveLength(3);
  expect(requests[0]).toBe(requests[2]);
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('Later unsaved entries');
  await page.reload();
  await expect(page.locator('[data-need-id]').filter({ hasText: summary })).toHaveCount(1);
});

test('refresh uses the newer status and Edit reads the exact current record', async ({
  page,
  context,
}) => {
  await signIn(page);
  const summary = `Fresh needs row ${Date.now()}`;
  const id = await publish(page, summary);
  const row = page.locator(`[data-need-id="${id}"]`);
  await row.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(row).toContainText('Closed · Revision 2');
  const other = await context.newPage();
  try {
    await other.goto(`${path}?status=all`);
    const otherRow = other.locator(`[data-need-id="${id}"]`);
    await otherRow.getByRole('button', { name: 'Reopen', exact: true }).click();
    await expect(otherRow).toContainText('Open · Revision 3');
    await page.getByRole('link', { name: 'All', exact: true }).click();
    await expect(row).toContainText('Open · Revision 3');
    await other.goto(`${path}?edit=${id}&status=all`);
    await other.getByLabel('Summary', { exact: true }).fill(`${summary} updated elsewhere`);
    await other.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor(other).getByRole('status')).toContainText('Saved and confirmed');
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(
      `${summary} updated elsewhere`,
    );
    await expect(editor(page)).toContainText('Editing saved revision 4');
  } finally {
    await other.close();
  }
});

test('conflict comparison and selection preserve dirty entries until explicit adoption', async ({
  page,
  context,
}) => {
  await signIn(page);
  const summary = `Conflicting need ${Date.now()}`;
  const id = await publish(page, summary);
  const other = await context.newPage();
  try {
    await other.goto(`${path}?edit=${id}&status=all`);
    await other.getByLabel('Summary', { exact: true }).fill(`${summary} from another editor`);
    await other.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor(other).getByRole('status')).toContainText('Saved and confirmed');
    await page.getByLabel('Summary', { exact: true }).fill('Keep this conflict draft');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor(page).getByRole('status')).toContainText('Someone changed this need');
    await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(
      'Keep this conflict draft',
    );
    await page.getByRole('button', { name: 'Adopt saved revision', exact: true }).click();
    await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(
      'Keep this conflict draft',
    );
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor(page).getByRole('status')).toContainText('Saved and confirmed');
    await other.reload();
    await expect(other.getByLabel('Summary', { exact: true })).toHaveValue(
      'Keep this conflict draft',
    );
  } finally {
    await other.close();
  }
});

test('lost update and status responses retry without a second revision', async ({ page }) => {
  await signIn(page);
  const original = `Revision recovery ${Date.now()}`;
  const id = await publish(page, original);
  let dropNext = true;
  await page.route(`**${path}*`, async (route) => {
    if (route.request().method() !== 'POST' || !dropNext) return route.continue();
    dropNext = false;
    await route.fetch();
    await route.abort('connectionfailed');
  });
  await page.getByLabel('Summary', { exact: true }).fill(`${original} updated`);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('response was lost');
  await page.getByLabel('Summary', { exact: true }).fill('Later text stays local');
  await page.getByRole('button', { name: 'Retry original attempt', exact: true }).click();
  await expect(editor(page).getByRole('status')).toContainText('Saved and confirmed');
  await expect(editor(page)).toContainText('Editing saved revision 2');
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('Later text stays local');
  const row = page.locator(`[data-need-id="${id}"]`);
  dropNext = true;
  await row.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(row.getByRole('alert')).toContainText('response was lost');
  await row.getByRole('button', { name: 'Check saved status', exact: true }).click();
  await expect(row).toContainText('Filled · Revision 3');
  await row.getByRole('button', { name: 'Retry original status change', exact: true }).click();
  await expect(row.getByRole('status')).toContainText('Saved and confirmed');
  await expect(row).toContainText('Filled · Revision 3');
  await page.reload();
  await expect(row).toContainText('Filled · Revision 3');
});

test('selection refresh preserves a dirty draft until the editor replaces it', async ({
  page,
  context,
}) => {
  await signIn(page);
  const summary = `Selection comparison ${Date.now()}`;
  const id = await publish(page, summary);
  const other = await context.newPage();
  try {
    await other.goto(`${path}?edit=${id}&status=all`);
    await other.getByLabel('Summary', { exact: true }).fill(`${summary} fresh`);
    await other.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor(other).getByRole('status')).toContainText('Saved and confirmed');
    await page.getByLabel('Summary', { exact: true }).fill('Keep my other draft');
    await page
      .locator(`[data-need-id="${id}"]`)
      .getByRole('button', { name: 'Edit', exact: true })
      .click();
    await expect(page.getByRole('region', { name: 'Saved version comparison' })).toContainText(
      `${summary} fresh`,
    );
    await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('Keep my other draft');
    await page.getByRole('button', { name: 'Replace entries with saved', exact: true }).click();
    await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(`${summary} fresh`);
    await expect(editor(page)).toContainText('Editing saved revision 2');
  } finally {
    await other.close();
  }
});

test('need filter controls follow clear links and browser Back', async ({ page }) => {
  await page.goto('/explore?needs=1&needKind=TESTING&skill=Rust');
  await expect(page.getByLabel('Need kind', { exact: true })).toHaveValue('TESTING');
  await expect(page.getByLabel('Skill', { exact: true })).toHaveValue('Rust');
  await page.getByRole('link', { name: 'Clear need kind', exact: true }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('needKind'));
  await expect(page.getByLabel('Need kind', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Skill', { exact: true })).toHaveValue('Rust');
  await page.goBack();
  await expect(page.getByLabel('Need kind', { exact: true })).toHaveValue('TESTING');
  await page.getByRole('link', { name: 'Clear skill', exact: true }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('skill'));
  await expect(page.getByLabel('Skill', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Need kind', { exact: true })).toHaveValue('TESTING');
});

test('saving into a paginated list keeps focus on the confirmation', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  const next = page.getByRole('link', { name: 'Next needs', exact: true });
  for (let index = 0; index < 26 && (await next.count()) === 0; index += 1) {
    await publish(page, `Pagination setup ${Date.now()} ${index}`);
    await page.getByRole('button', { name: 'Start a new need', exact: true }).click();
  }
  await expect(next).toBeVisible();
  const previousCursor = (await next.getAttribute('href'))!;
  await publish(page, `Paginated save confirmation ${Date.now()}`);
  await expect(next).not.toHaveAttribute('href', previousCursor);
  await expect(editor(page).getByRole('status')).toBeFocused();
});

test('a rejected creation retry accepts corrected entries without losing the creation identity', async ({
  page,
}) => {
  await signIn(page);
  const summary = `Rejected destination ${Date.now()}`;
  await page.getByLabel('Summary', { exact: true }).fill(summary);
  await page.getByLabel('Destination link', { exact: true }).fill(`/p/${slug}/tasks/missing-task`);
  let dropped = false;
  await page.route(`**${path}*`, async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue();
    dropped = true;
    await route.fetch();
    await route.abort('connectionfailed');
  });
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('response was lost');
  await page.getByRole('button', { name: 'Retry original attempt', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('unavailable');
  await expect(page.getByRole('button', { name: 'Publish need', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Start a new need', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(summary);
  await page.getByLabel('Destination link', { exact: true }).fill('');
  await publish(page, summary);
});

test('a prior saved creation cannot duplicate after an unknown response and account rejection', async ({
  page,
  context,
}) => {
  await signIn(page);
  const summary = `Existing creation ${Date.now()}`;
  await page.getByLabel('Summary', { exact: true }).fill(summary);
  let dropped = false;
  await page.route(`**${path}*`, async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue();
    dropped = true;
    await route.fetch();
    await route.abort('connectionfailed');
  });
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('response was lost');
  const cookies = await context.cookies();
  await context.clearCookies();
  await page.getByRole('button', { name: 'Retry original attempt', exact: true }).click();
  await expect(editor(page).getByRole('alert')).toContainText('account changed');
  await context.addCookies(cookies);
  await page.getByLabel('Summary', { exact: true }).fill(`${summary} later draft`);
  await page.getByRole('button', { name: 'Publish need', exact: true }).click();
  await expect(editor(page).getByRole('status')).toContainText('already saved');
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue(`${summary} later draft`);
  await expect(page.getByRole('region', { name: 'Saved version comparison' })).toContainText(
    summary,
  );
  await page.reload();
  await expect(page.locator('[data-need-id]').filter({ hasText: summary })).toHaveCount(1);
  await expect(
    page.locator('[data-need-id]').filter({ hasText: `${summary} later draft` }),
  ).toHaveCount(0);
});

test('malformed needs navigation returns the normal not-found page', async ({ page }) => {
  await signIn(page);
  for (const query of ['after=broken', 'edit=invalid%2Fid']) {
    const response = await page.goto(`${path}?${query}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Not found', exact: true })).toBeVisible();
  }
});
