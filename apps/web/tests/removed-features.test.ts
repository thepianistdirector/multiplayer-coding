import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));

// Runners, capacity pledges, releases, the credit treasury, build jams, paid plans and checkout were deleted (#203).
const PROMISE = /fuel soon|fuel line|crowdfunding|capacity pledg|pledging agent capacity|paired (runner|program)|ship a release|every release shows|lend a capped key|partner credits|back a project with inference|build jam|community jam|jam sponsor|pricing page|href="\/pricing"|creator plans?|lemon ?squeezy/i;

it('promises nothing that was removed', () => {
  const hits = ['app', 'components', 'lib'].flatMap((dir) =>
    readdirSync(join(webRoot, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .flatMap((file) =>
        readFileSync(join(webRoot, dir, file), 'utf8')
          .split('\n')
          .flatMap((line, index) => (PROMISE.test(line) ? [`${dir}/${file}:${index + 1}`] : [])),
      ),
  );
  expect(hits).toEqual([]);
});
