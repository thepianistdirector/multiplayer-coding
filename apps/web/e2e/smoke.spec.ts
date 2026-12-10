import { expect, test } from '@playwright/test';

test('landing and explore render product chrome', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /back open source/i })).toBeVisible();
  await page.goto('/projects');
  await expect(
    page.getByRole('heading', { name: 'Find a project. Give it agent time.' }),
  ).toBeVisible();
  await expect(page.getByText('Neon Colony')).toBeVisible();
});

test('private project is not listed', async ({ page }) => {
  await page.goto('/projects');
  await expect(page.getByText('Project Aster')).toHaveCount(0);
});

// Next includes the requested slug in Flight routing. It is public input; compare
// the entire response after replacing only that echo, preserving every other byte.
test('anonymous private org and missing org are identical 404s', async ({ request }) => {
  const privateOrg = await request.get('/o/aster-labs');
  const missingOrg = await request.get('/o/aster-dynamics');
  expect(privateOrg.status()).toBe(404);
  expect(missingOrg.status()).toBe(404);
  expect((await privateOrg.text()).replaceAll('aster-labs', 'requested-org')).toBe(
    (await missingOrg.text()).replaceAll('aster-dynamics', 'requested-org'),
  );
  expect(await privateOrg.text()).not.toContain('Aster Labs');
});

test('anonymous private project and missing project are identical 404s', async ({ request }) => {
  const privateProject = await request.get('/p/project-aster');
  const missingProject = await request.get('/p/does-not-exist');
  expect(privateProject.status()).toBe(404);
  expect(missingProject.status()).toBe(404);
  expect((await privateProject.text()).replaceAll('project-aster', 'requested-project')).toBe(
    (await missingProject.text()).replaceAll('does-not-exist', 'requested-project'),
  );
  expect(await privateProject.text()).not.toContain('Project Aster');
});

test('an old chat link to a private project is a 404 like a missing one', async ({ request }) => {
  const privateChannel = await request.get('/p/project-aster/channels/chn_secret');
  const missingChannel = await request.get('/p/no-such-project/channels/chn_secret');
  expect(privateChannel.status()).toBe(404);
  expect(missingChannel.status()).toBe(404);
  expect((await privateChannel.text()).replaceAll('project-aster', 'requested-project')).toBe(
    (await missingChannel.text()).replaceAll('no-such-project', 'requested-project'),
  );
  expect(await privateChannel.text()).not.toContain('Project Aster');
});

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
