import { expect, test } from '@playwright/test';

test('landing and the project list render', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /we built the bouncer/i })).toBeVisible();
  await page.goto('/projects');
  await expect(
    page.getByRole('heading', { name: 'Find a project. Give it agent time.' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Neon Colony' })).toBeVisible();
});

test('private project is not listed', async ({ page }) => {
  await page.goto('/projects');
  await expect(page.getByText('Project Aster')).toHaveCount(0);
});

/**
 * Everything a response says, apart from how it was cut. Next streams the same page in chunks
 * whose boundaries and order depend on timing. The requested slug is echoed back in routing
 * data: it is the visitor's own input, so only that echo is replaced.
 */
function sent(body: string, slug: string) {
  const text = body.replaceAll(slug, 'requested-project');
  const chunk = /<script>self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)<\/script>/g;
  const stream = [...text.matchAll(chunk)].map((match) => JSON.parse(match[1]!) as string).join('');
  return { page: text.replace(chunk, ''), stream: stream.split('\n').sort() };
}

for (const [name, privatePath, missingPath, missingSlug] of [
  ['project', '/p/project-aster', '/p/does-not-exist', 'does-not-exist'],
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
