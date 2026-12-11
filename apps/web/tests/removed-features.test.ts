import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));

function linesMatching(pattern: RegExp, dirs: string[]): string[] {
  return dirs.flatMap((dir) =>
    readdirSync(join(webRoot, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|mjs)$/.test(file))
      .flatMap((file) =>
        readFileSync(join(webRoot, dir, file), 'utf8')
          .split('\n')
          .flatMap((line, index) => (pattern.test(line) ? [`${dir}/${file}:${index + 1}`] : [])),
      ),
  );
}

// Runners, capacity pledges, releases, the credit treasury, build jams, paid plans and checkout were deleted (#203).
const PROMISE = /fuel soon|fuel line|crowdfunding|capacity pledg|pledging agent capacity|paired (runner|program)|ship a release|every release shows|lend a capped key|partner credits|back a project with inference|build jam|community jam|jam sponsor|pricing page|href="\/pricing"|creator plans?|lemon ?squeezy/i;

it('promises nothing that was removed', () => {
  expect(linesMatching(PROMISE, ['app', 'components', 'lib'])).toEqual([]);
});

// Clerk is the only sign-in provider; Supabase auth was deleted (#203).
it('keeps no Supabase sign-in code', () => {
  expect(
    linesMatching(/supabase/i, ['app', 'components', 'lib', 'public', '../../packages/server/src', '../../packages/config/src']),
  ).toEqual([]);
});

// Project needs (open roles) duplicated quests and nobody ever published one; deleted (#203).
it('keeps no project needs', () => {
  expect(
    linesMatching(
      /ProjectNeed|project-needs|tanduna\.needs|DiscoveryNeeds|\/needs\b|needs\.(publish|list|get|update|set_status|find_created)/i,
      ['app', 'components', 'lib', '../../packages/server/src'],
    ),
  ).toEqual([]);
});

// No project ever belonged to a Tanduna organization, so its pages were deleted (#203).
// The server still honours organization roles until their tables are dropped.
it('keeps no organization pages', () => {
  expect(
    linesMatching(
      /['"`]\/o\/|\/app\/organizations|\/organization-(form|settings|project)|load-org\b|(list|get|create|update)\w*Organization/,
      ['app', 'components', 'lib'],
    ),
  ).toEqual([]);
});

// Quest questions duplicated the pull request and the project's issues; deleted (#203).
it('keeps no quest questions', () => {
  expect(
    linesMatching(/task_?questions?|task-question/i, ['app', 'components', 'lib', '../../packages/server/src']),
  ).toEqual([]);
});

// Following a project only filled a list on Home; deleted (#203).
it('keeps no project follows', () => {
  expect(
    linesMatching(/follow(ed|ing)?-?project|project-?follow|followed (public )?project|\bunfollow|joining, following/i, [
      'app',
      'components',
      'lib',
      '../../packages/server/src',
    ]),
  ).toEqual([]);
});

// Chat was a second place to discuss what pull requests and issues already hold; deleted (#203).
it('keeps no channels or threads in the web app', () => {
  expect(
    linesMatching(
      /\/channels\/|\/threads\/|channelId|threadId|ChannelHistory|ThreadedConversation|tanduna\.(channels|threads)\./,
      ['app', 'components', 'lib'],
    ),
  ).toEqual([]);
});

it('points nobody at a channel in copy or illustrations', () => {
  expect(linesMatching(/\bchannels?\b(?!\.write)|name="hash"/i, ['app', 'components', 'lib'])).toEqual([]);
});

// The server half of the same removal. The tables stay until they are dropped, so SQL still names them.
it('keeps no chat in the server', () => {
  expect(
    linesMatching(
      /postMessage|postThreadReply|MessageThread|ThreadSubscription|MessageReaction|ChannelHistory|ChannelConversation|advanceChannelRead|listChannelUnread|ScopedChannel|realtime/,
      ['../../packages/server/src'],
    ),
  ).toEqual([]);
});

// One store: web tests talk to PostgreSQL, as production does.
it('builds no in-memory store in the web tests', () => {
  expect(linesMatching(/new\s+MultiplayerApp\b|\bseedApp\(\)/, ['tests'])).toEqual([]);
});

it('builds no in-memory store in the server tests', () => {
  expect(linesMatching(/\bMultiplayerApp\b|persistDatabase|loadDatabase/, ['../../packages/server/tests'])).toEqual([]);
});

it('ships no file-backed store', () => {
  const pattern = /\bMultiplayerApp\b|PERSISTENCE_MODE|persistDatabase|createFileBackedApp|\bemptyDatabase\b/;
  expect(
    linesMatching(pattern, ['../../packages/server/src', '../../packages/config/src', '../../scripts', 'lib']),
  ).toEqual([]);
  for (const file of ['wrangler.jsonc', '../../.env.example']) {
    expect(readFileSync(join(webRoot, file), 'utf8'), file).not.toMatch(pattern);
  }
});

// No page and no agent tool could withdraw, correct or agent-review a plan; deleted (#203).
it('keeps no way to withdraw, correct or agent-review a plan', () => {
  expect(
    linesMatching(
      /withdrawTaskPublication|TaskPublicationCorrectionDraft|getMaintainerReviewBrief|submitMaintainerReview/i,
      ['app', 'components', 'lib', '../../packages/server/src'],
    ),
  ).toEqual([]);
});
