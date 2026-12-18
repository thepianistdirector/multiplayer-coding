import { writeFile } from 'node:fs/promises';
import { expect, test, type BrowserContext } from '@playwright/test';

// Two sign-ins in all, each session reused at both widths: bob's ninth in the whole suite, under the
// ten-attempt limit, for a project with a repository, and founder's first for one without.
// No other browser test reads either project, since every run here leaves a quest behind.
const CONNECTED = {
  email: 'bob@local.test',
  project: 'localmind',
  repository: 'tanduna-demo/localmind',
};
const DISCONNECTED = { email: 'founder@local.test', project: 'project-aster', repository: null };
const LONG = `packages/visualisation/src/${'deeply-nested-directory/'.repeat(9)}renderer.test.tsx`;
const required = {
  title: '  Label every satellite in the preview  ',
  goal: '  People can tell the satellites apart.\n    Even the small ones.  ',
  body: '## Steps\n\n1. Add a <label> to each satellite.\n   Keep `this` & that.\n',
  acceptanceCriteria: 'Every satellite has a label\n\n   Labels survive a reload   \n',
};
const optional = {
  allowedPaths: ` apps/map/**\n${LONG}\n\n`,
  prohibitedPaths: 'generated/**',
  requiredCommands: `pnpm test\n  pnpm exec playwright test ${LONG} --reporter=line && echo "<done>"  `,
};
const LISTS = [
  'acceptanceCriteria',
  'allowedPaths',
  'prohibitedPaths',
  'requiredCommands',
] as const;
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];

const sessions = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>();
const block = (items: string[], language: string) =>
  items.length ? `\`\`\`${language}\n${items.join('\n')}\n\`\`\`` : 'None saved.';

test.describe('the contributor brief preview on the new-quest form', () => {
  // Serial, so a failure cannot restart the worker and sign in again.
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ browser }) => {
    for (const { email } of [CONNECTED, DISCONNECTED]) {
      const page = await browser.newPage();
      await page.goto('/auth/sign-in');
      await page.locator('input[name=email]').fill(email);
      await page.locator('input[name=password]').fill('password123');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page).toHaveURL(/\/me$/);
      sessions.set(email, await page.context().storageState());
      await page.close();
    }
  });

  for (const viewport of viewports) {
    for (const target of [CONNECTED, DISCONNECTED]) {
      const state = target.repository ? 'connected' : 'disconnected';
      test(`${state} project: preview, edit, save and the resulting brief (${viewport.name})`, async ({
        browser,
      }, testInfo) => {
        const context = await browser.newContext({
          storageState: sessions.get(target.email)!,
          viewport,
        });
        const page = await context.newPage();
        const field = (name: string) => page.locator(`#task-create-${name}`);
        const preview = page.getByTestId('quest-brief-preview');
        const part = (name: string) => preview.locator(`[aria-labelledby="quest-brief-${name}"]`);
        const text = (name: string) => part(name).locator('p').first().textContent();
        const fill = async (values: Record<string, string>) => {
          for (const [name, value] of Object.entries(values)) await field(name).fill(value);
        };
        const open = async () => {
          await preview.locator('summary').focus();
          await page.keyboard.press('Enter');
          await expect(preview).toHaveAttribute('open', '');
        };

        // The preview reads React state, so the form has to be hydrated.
        await page.goto(`/projects/${target.project}/quests/new`);
        await page.waitForLoadState('networkidle');
        const entered: Record<string, string> = {
          ...required,
          ...(target.repository ? optional : {}),
        };
        if (target.repository) {
          await fill(entered);
          await page.locator('input[name="sizeClass"][value="S"]').check();
        } else {
          // A refused save keeps what was typed, and the preview says what is still missing.
          await fill({ title: required.title, body: required.body });
          await page.getByRole('button', { name: 'Save draft' }).click();
          await expect(page.getByText('Check the highlighted fields.')).toBeVisible();
          await open();
          expect(await text('body')).toBe(required.body);
          await expect(part('goal')).toContainText('Missing. Required');
          await fill({ goal: required.goal, acceptanceCriteria: required.acceptanceCriteria });
          await preview.locator('summary').press('Enter');
        }
        await expect(preview).not.toHaveAttribute('open');
        const writes: string[] = [];
        page.on('request', (request) => {
          if (request.method() !== 'GET') writes.push(`${request.method()} ${request.url()}`);
        });

        // Opened from the keyboard, it shows each entry as submission will read it.
        await open();
        await expect.poll(() => text('title')).toBe(required.title.trim());
        expect(await text('goal')).toBe(required.goal);
        expect(await text('body')).toBe(required.body);
        const lists = {} as Record<(typeof LISTS)[number], string[]>;
        for (const name of LISTS) {
          lists[name] = await part(name).locator('li').allTextContents();
          const lines = (entered[name] ?? '').split('\n').map((line) => line.trim());
          expect(lists[name], name).toEqual(lines.filter(Boolean));
          if (!lists[name].length) await expect(part(name)).toContainText('None entered. Optional');
        }
        const budget = target.repository
          ? '300 changed lines (size S)'
          : '600 changed lines (size M)';
        await expect(part('sizeClass')).toContainText(budget);

        // It agrees with the form about the repository and what can be done without one.
        const setup = part('repository').getByRole('link', { name: 'Connect a GitHub repository' });
        const formState = page.getByTestId('task-create-repository');
        const publish = page.getByRole('button', { name: 'Publish quest' });
        if (target.repository) {
          await expect(part('repository')).toContainText(target.repository);
          await expect(formState).toContainText(target.repository);
          await expect(setup).toHaveCount(0);
        } else {
          await expect(publish).toHaveCount(0);
          // Both setup links go to the same place and read as links, not as body text.
          for (const link of [formState.getByRole('link'), setup]) {
            await expect(link).toHaveAttribute('href', `/projects/${target.project}/settings`);
            await expect(link).toHaveCSS('text-decoration-line', 'underline');
          }
          await part('sizeClass').getByRole('link', { name: 'Edit size' }).focus();
          await page.keyboard.press('Tab');
          await expect(setup).toBeFocused();
        }

        // Long paths and commands wrap inside the page at this width.
        for (const item of await part('requiredCommands').locator('li').all())
          await expect(item).toBeVisible();
        expect(await preview.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
        const root = page.locator('html');
        expect(await root.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
        await page.screenshot({
          path: testInfo.outputPath(`preview-${state}-${viewport.name}.png`),
          fullPage: true,
        });

        // Back to a field from the preview, edit it, close and reopen: nothing typed is lost.
        const goal = `${required.goal}\nEdited after the preview.`;
        await part('goal').getByRole('link', { name: 'Edit goal' }).press('Enter');
        await expect(field('goal')).toBeFocused();
        await field('goal').fill(goal);
        await expect.poll(() => text('goal')).toBe(goal);
        await preview.locator('summary').press('Enter');
        await expect(preview).not.toHaveAttribute('open');
        for (const [name, value] of Object.entries({ ...entered, goal }))
          await expect(field(name)).toHaveValue(value);
        await open();
        expect(await text('goal')).toBe(goal);
        expect(writes).toEqual([]);

        // What is saved is what the preview said. A browser sends each line break as CRLF.
        await (
          target.repository ? publish : page.getByRole('button', { name: 'Save draft' })
        ).click();
        await expect(page).toHaveURL(/\/quests\/tsk_[\w-]+(\?notice=published)?$/);
        if (target.repository)
          await expect(page.getByRole('status').filter({ hasText: 'Published.' })).toBeVisible();
        // Fetched by the page itself: the session cookie is Secure, which only the browser sends here.
        const sent = await page.evaluate(
          (address) => fetch(address).then((response) => response.text()),
          `${new URL(page.url()).pathname}/brief`,
        );
        await writeFile(testInfo.outputPath(`brief-${state}-${viewport.name}.md`), sent);
        const markdown = sent.replace(/\r\n/g, '\n');
        const saved = (heading: string) =>
          markdown.split(`## ${heading}\n\n`)[1]!.split('\n\n## ')[0]!;
        expect(markdown).toContain(block([required.title.trim()], 'text'));
        expect(saved('Objective')).toBe(block([goal], 'markdown'));
        expect(saved('Work instructions')).toBe(block([required.body], 'markdown'));
        expect(saved('Acceptance criteria')).toBe(
          lists.acceptanceCriteria
            .map((item, index) => `**${index + 1}.**\n\n${block([item], 'markdown')}`)
            .join('\n\n'),
        );
        expect(saved('Allowed work paths')).toBe(block(lists.allowedPaths, 'text'));
        expect(saved('Excluded work paths')).toBe(block(lists.prohibitedPaths, 'text'));
        expect(saved('Proof commands')).toBe(block(lists.requiredCommands, 'sh'));
        expect(saved('Size budget')).toContain(budget);
        expect(markdown).toContain(
          target.repository
            ? `https://github.com/${target.repository}`
            : 'No repository is connected.',
        );
        await context.close();
      });
    }
  }
});
