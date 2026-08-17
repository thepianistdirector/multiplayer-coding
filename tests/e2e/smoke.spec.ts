import { expect, test } from '@playwright/test';

test('landing and explore render product chrome', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /join a project/i })).toBeVisible();
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible();
  await expect(page.getByText('Neon Colony')).toBeVisible();
});

test('private project is not listed', async ({ page }) => {
  await page.goto('/explore');
  await expect(page.getByText('Project Aster')).toHaveCount(0);
});

test('anonymous private org and missing org are identical 404s', async ({ request }) => {
  const privateOrg = await request.get('/o/aster-labs');
  const missingOrg = await request.get('/o/aster-dynamics');
  expect(privateOrg.status()).toBe(404);
  expect(missingOrg.status()).toBe(404);
  expect(await privateOrg.text()).toBe(await missingOrg.text());
});

test('anonymous private project and missing project are identical 404s', async ({ request }) => {
  const privateProject = await request.get('/p/project-aster');
  const missingProject = await request.get('/p/does-not-exist');
  expect(privateProject.status()).toBe(404);
  expect(missingProject.status()).toBe(404);
  expect(await privateProject.text()).toBe(await missingProject.text());
});

test('anonymous private channel URL is 404', async ({ request }) => {
  const privateChannel = await request.get('/p/project-aster/channels/chn_secret');
  const missingChannel = await request.get('/p/no-such-project/channels/chn_secret');
  expect(privateChannel.status()).toBe(404);
  expect(missingChannel.status()).toBe(404);
  expect(await privateChannel.text()).toBe(await missingChannel.text());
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
