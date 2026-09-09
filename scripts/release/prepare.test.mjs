import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { committedReader, loadYaml, planRelease, prepareRelease, validateOutput, assertTransferLimits, baselineDelta } from './prepare-lib.mjs';

const sourceRepo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRepo, encoding: 'utf8' }).trim();
const YAML = loadYaml(sourceRepo);
const assets = JSON.parse(fs.readFileSync(new URL('./static-assets.json', import.meta.url)));
const cli = fileURLToPath(new URL('./prepare.mjs', import.meta.url));
let sandbox, repo, commit;
const fixtureGit = (...args) => execFileSync('git', ['-c', 'user.name=Release Tool Fixture', '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function write(name, value) { const target = path.join(repo, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)); }
function output(name) { return path.join(sandbox, name); }
function run(...args) { return spawnSync(process.execPath, [cli, ...args], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH } }); }

before(() => {
  const temporary = process.env.RELEASE_TEST_TMPDIR || os.tmpdir();
  sandbox = fs.mkdtempSync(path.join(temporary, 'portable-release-test-'));
  repo = path.join(sandbox, 'repo'); fs.mkdirSync(repo);
  fixtureGit('-c', 'init.defaultBranch=fixture', 'init');
  write('package.json', { name: 'fixture-root', packageManager: 'pnpm@10.0.0', pnpm: { overrides: { example: '1.0.0' } }, devDependencies: { '@fixture/dev': 'workspace:*' } });
  write('apps/web/package.json', { name: '@fixture/web', scripts: { build: 'next build' }, dependencies: { '@fixture/server': 'workspace:*', '@fixture/ui': 'workspace:*' }, optionalDependencies: { '@fixture/optional': 'workspace:*' }, devDependencies: { typescript: '5.9.2' }, engines: { node: '22.x' } });
  for (const name of ['dev', 'server', 'domain', 'ui', 'optional', 'unused']) {
    write(`packages/${name}/package.json`, { name: '@fixture/'+name, version: '0.0.1', ...(name === 'server' ? { dependencies: { '@fixture/domain': 'workspace:*' } } : {}) });
    write(`packages/${name}/src/index.ts`, `export const value = '${name} committed';\n`);
  }
  write('apps/web/app/page.tsx', 'export default function Page() { return "committed source"; }\n');
  write('apps/web/lib/runtime.ts', 'export const committed = true;\n');
  write('apps/web/tests/excluded.test.ts', 'excluded test');
  write('packages/server/tests/excluded.test.ts', 'excluded test');
  write('packages/db/migrations/fixture.sql', 'excluded SQL');
  write('docs/fixture.md', 'excluded docs');
  write('apps/web/next.config.ts', 'export default {};\n');
  write('apps/web/playwright.config.ts', 'export default {};\n');
  write('packages/server/vitest.config.ts', 'export default {};\n');
  write('packages/server/tsconfig.json', { extends: '../../tsconfig.base.json' });
  write('packages/server/README.md', 'Synthetic package documentation');
  write('packages/server/docs/usage.md', 'Synthetic package documentation');
  write('apps/web/tsconfig.json', { extends: '../../tsconfig.base.json', include: ['**/*.ts'], exclude: ['node_modules'] });
  write('tsconfig.base.json', { compilerOptions: { strict: true } });
  write('apps/web/tailwind.config.ts', "export default {content:['../../packages/ui/src/**/*.tsx']};\n");
  const importers = { '.': { devDependencies: { '@fixture/dev': { specifier: 'workspace:*', version: 'link:packages/dev' } } }, 'apps/web': {
    dependencies: { '@fixture/server': { specifier: 'workspace:*', version: 'link:../../packages/server' }, '@fixture/ui': { specifier: 'workspace:*', version: 'link:../../packages/ui' } },
    optionalDependencies: { '@fixture/optional': { specifier: 'workspace:*', version: 'link:../../packages/optional' } }, devDependencies: { typescript: { specifier: '5.9.2', version: '5.9.2' } },
  }, 'apps/unrelated': {} };
  for (const name of ['dev', 'server', 'domain', 'ui', 'optional', 'unused']) importers['packages/'+name] = {};
  write('pnpm-lock.yaml', YAML.stringify({ lockfileVersion: '9.0', importers, packages: { 'typescript@5.9.2': { resolution: { integrity: 'fixture-only' } } }, snapshots: { 'typescript@5.9.2': {} } }));
  write('pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n  - 'packages/*'\n");
  for (const asset of assets) write('apps/web/'+asset.path, execFileSync('git', ['show', `${sourceCommit}:apps/web/${asset.path}`], { cwd: sourceRepo, maxBuffer: 4_000_000 }));
  fixtureGit('add', '--', 'package.json', 'apps', 'packages', 'docs', 'tsconfig.base.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml');
  fixtureGit('commit', '-m', 'Synthetic release packaging fixture');
  commit = fixtureGit('rev-parse', 'HEAD').trim();
  // Local tool dependency only; it is neither committed nor included in the package.
  fs.symlinkSync(path.join(sourceRepo, 'node_modules'), path.join(repo, 'node_modules'), 'dir');
});
after(() => { if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true }); });

test('historical comparison accounts for reviewed non-web security paths and still rejects unknown siblings', () => {
  const local = path.join(sandbox, 'non-web-history'); fs.mkdirSync(local);
  const localGit = (...args) => execFileSync('git', ['-c', 'user.name=Release Tool Fixture', '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: local, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  localGit('-c', 'init.defaultBranch=fixture', 'init'); localGit('commit', '--allow-empty', '-m', 'Synthetic baseline');
  const baseline = localGit('rev-parse', 'HEAD').trim();
  const paths = ['apps/edge/src/api.ts', 'apps/edge/src/events.ts', 'crates/codex-adapter/src/lib.rs', 'crates/runner-cli/src/main.rs', 'crates/runner-core/src/engine.rs', 'crates/runner-core/src/tests.rs'];
  for (const name of paths) { const target = path.join(local, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, 'synthetic non-web fixture\n'); }
  localGit('add', '.'); localGit('commit', '-m', 'Reviewed non-web paths');
  const accepted = localGit('rev-parse', 'HEAD').trim();
  const comparison = baselineDelta(committedReader(local, accepted), [], baseline);
  assert.equal(comparison.status, 'COMPARED'); assert.equal(comparison.changes.length, paths.length);
  assert.deepEqual(comparison.changes.map(row => row.source).sort(), paths.sort());
  assert(comparison.changes.every(row => row.disposition === 'reviewed edge or Rust surface excluded from web deployment'));
  for (const name of ['apps/edge/src/unreviewed.ts', 'crates/runner-core/new-config.toml', 'apps/web/middleware.ts']) {
    const target = path.join(local, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, 'unknown boundary\n');
    localGit('add', name); localGit('commit', '-m', 'Unknown boundary fixture');
    const current = localGit('rev-parse', 'HEAD').trim();
    assert.throws(() => baselineDelta(committedReader(local, current), [], accepted), /Unaccounted committed delta/);
    fs.unlinkSync(target); localGit('add', name); localGit('commit', '-m', 'Remove unknown fixture');
  }
});

test('roadmap documentation tooling is excluded exactly without admitting adjacent scripts', () => {
  const local = path.join(sandbox, 'roadmap-history'); fs.mkdirSync(local);
  const localGit = (...args) => execFileSync('git', ['-c', 'user.name=Release Tool Fixture', '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: local, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  localGit('-c', 'init.defaultBranch=fixture', 'init'); localGit('commit', '--allow-empty', '-m', 'Synthetic roadmap baseline');
  const baseline = localGit('rev-parse', 'HEAD').trim();
  fs.mkdirSync(path.join(local, 'scripts'));
  fs.writeFileSync(path.join(local, 'scripts/roadmap-status.mjs'), 'Synthetic local documentation generator\n');
  localGit('add', 'scripts/roadmap-status.mjs'); localGit('commit', '-m', 'Reviewed roadmap tool');
  const accepted = localGit('rev-parse', 'HEAD').trim();
  assert.deepEqual(baselineDelta(committedReader(local, accepted), [], baseline).changes, [
    { status: 'A', source: 'scripts/roadmap-status.mjs', disposition: 'local roadmap documentation tooling excluded' },
  ]);
  const reader = committedReader(repo, commit);
  const original = planRelease(reader, YAML);
  const plan = planRelease({ ...reader, entries: [...reader.entries, { name: 'scripts/roadmap-status.mjs', mode: '100644', type: 'blob' }], read: name => {
    assert.notEqual(name, 'scripts/roadmap-status.mjs', 'Local documentation bytes must not enter the web package');
    return reader.read(name);
  } }, YAML);
  assert.equal(plan.serialized, original.serialized);
  for (const source of ['scripts/roadmap-status.ts', 'scripts/roadmap-runtime.mjs', 'scripts/build.mjs']) {
    fs.writeFileSync(path.join(local, source), 'Unreviewed adjacent script\n');
    localGit('add', source); localGit('commit', '-m', 'Unknown adjacent script');
    const candidate = localGit('rev-parse', 'HEAD').trim();
    assert.throws(() => baselineDelta(committedReader(local, candidate), [], accepted), error => error.message.includes(`Unaccounted committed delta from optional R24 baseline: ${source}`));
    fs.unlinkSync(path.join(local, source)); localGit('add', source); localGit('commit', '-m', 'Remove synthetic adjacent script');
  }
});

test('reviewed PR22 browser tests and desktop paths have exact nondeployment dispositions', () => {
  const paths = [
    ['apps/web/e2e/smoke.spec.ts', 'test excluded'],
    ['apps/web/e2e/workspace-recovery.spec.ts', 'test excluded'],
    ['apps/web/e2e/project-needs.spec.ts', 'test excluded'],
    ['apps/web/playwright.config.ts', 'test configuration excluded'],
    ['apps/runner-desktop/src-tauri/src/lib.rs', 'reviewed edge or Rust surface excluded from web deployment'],
    ['apps/runner-desktop/src-tauri/src/main.rs', 'reviewed edge or Rust surface excluded from web deployment'],
    ['crates/runner-core/README.md', 'repository documentation excluded'],
  ];
  const local = path.join(sandbox, 'pr22-history'); fs.mkdirSync(local);
  const localGit = (...args) => execFileSync('git', ['-c', 'user.name=Release Tool Fixture', '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: local, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  localGit('-c', 'init.defaultBranch=fixture', 'init'); localGit('commit', '--allow-empty', '-m', 'Synthetic PR22 baseline');
  const baseline = localGit('rev-parse', 'HEAD').trim();
  for (const [source] of paths) { const target = path.join(local, source); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, 'Synthetic reviewed nondeployment input\n'); }
  localGit('add', '.'); localGit('commit', '-m', 'Reviewed PR22 nondeployment inputs');
  const accepted = localGit('rev-parse', 'HEAD').trim();
  const comparison = baselineDelta(committedReader(local, accepted), [], baseline);
  assert.equal(comparison.status, 'COMPARED');
  assert.deepEqual(comparison.changes.map(row => [row.source, row.disposition]).sort(), paths.slice().sort());

  // Inventory must work independently of history and cannot change upload bytes.
  const reader = committedReader(repo, commit);
  const original = planRelease(reader, YAML);
  const extra = paths.map(([name]) => ({ name, mode: '100644', type: 'blob' })).filter(entry => !reader.entries.some(row => row.name === entry.name));
  const plan = planRelease({ ...reader, entries: [...reader.entries, ...extra], read: name => {
    assert(!extra.some(row => row.name === name), 'Excluded bytes must never be read into a deployment');
    return reader.read(name);
  } }, YAML);
  assert.equal(plan.serialized, original.serialized);
  for (const [source, disposition] of paths.filter(([source]) => source.startsWith('apps/web/'))) {
    assert(plan.report.runtimeInventory.some(row => row.source === source && row.disposition === disposition));
  }
  assert(!plan.report.sourceUnchanged.some(row => paths.some(([source]) => source === row.source)));

  for (const source of ['apps/web/e2e/runtime.ts', 'apps/web/e2e/unknown.spec.ts', 'apps/web/playwright.config.mjs', 'apps/runner-desktop/src-tauri/src/unknown.rs', 'apps/runner-desktop/src-tauri/tauri.conf.json', 'crates/runner-core/README.ts']) {
    const target = path.join(local, source); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, 'Synthetic unknown adjacent input\n');
    localGit('add', source); localGit('commit', '-m', 'Unknown adjacent boundary');
    const current = localGit('rev-parse', 'HEAD').trim();
    assert.throws(() => baselineDelta(committedReader(local, current), [], accepted), error => error.message.includes(`Unaccounted committed delta from optional R24 baseline: ${source}`));
    if (source.startsWith('apps/web/')) {
      assert.throws(() => planRelease({ ...reader, entries: [...reader.entries, ...extra, { name: source, mode: '100644', type: 'blob' }] }, YAML), error => error.message.includes(`Unmapped runtime/configuration input: ${source}`));
    }
    fs.unlinkSync(target); localGit('add', source); localGit('commit', '-m', 'Remove unknown adjacent fixture');
  }
});

test('clean committed tree packages the full dependency closure and all five transformations', () => {
  const report = prepareRelease({ cwd: repo, commit, out: output('clean') });
  assert.equal(report.baselineComparison.status, 'NOT_AVAILABLE_IN_LOCAL_HISTORY');
  assert.deepEqual(report.workspacePackages, ['packages/dev', 'packages/domain', 'packages/optional', 'packages/server', 'packages/ui']);
  assert.equal(report.configurationOnly.length, 5); assert.equal(report.staticAssets.length, 14);
  for (const source of ['apps/web/playwright.config.ts', 'packages/server/vitest.config.ts', 'packages/server/tsconfig.json', 'packages/server/README.md', 'packages/server/docs/usage.md']) {
    assert(report.runtimeInventory.some(row => row.source === source && row.disposition.includes('excluded')));
    assert(!report.sourceUnchanged.some(row => row.source === source));
  }
  const root = path.join(output('clean'), 'packed/apps/web');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
  assert.equal(manifest.name, '@fixture/web'); assert.equal(manifest.packageManager, 'pnpm@10.0.0');
  assert.deepEqual(manifest.devDependencies, { '@fixture/dev': 'workspace:*', typescript: '5.9.2' });
  assert.deepEqual(manifest.pnpm, { overrides: { example: '1.0.0' } });
  const original = YAML.parse(fixtureGit('show', `${commit}:pnpm-lock.yaml`));
  const lock = YAML.parse(fs.readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  assert.deepEqual(lock.packages, original.packages); assert.deepEqual(lock.snapshots, original.snapshots);
  assert.equal(lock.importers['.'].dependencies['@fixture/server'].version, 'link:packages/server');
  assert.equal(lock.importers['.'].optionalDependencies['@fixture/optional'].version, 'link:packages/optional');
  assert.equal(lock.importers['apps/unrelated'], undefined); assert.equal(lock.importers['packages/unused'], undefined);
  assert.deepEqual(YAML.parse(fs.readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8')), { packages: ['packages/*'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'tsconfig.json'))), { extends: './tsconfig.base.json', include: ['**/*.ts'], exclude: ['node_modules', 'packages'] });
  assert.equal(fs.readFileSync(path.join(root, 'tailwind.config.ts'), 'utf8'), "export default {content:['./packages/ui/src/**/*.tsx']};\n");
  const archive = JSON.parse(gunzipSync(fs.readFileSync(path.join(root, 'workspace-sources.json.gz'))));
  assert(archive.some(row => row.path === 'packages/domain/src/index.ts'));
  assert(archive.some(row => row.path === 'lib/runtime.ts'));
  assert(!fs.existsSync(path.join(root, 'lib/runtime.ts')));
  for (const row of report.sourceUnchanged) {
    const actual = (row.destination.startsWith('packages/') || row.destination.startsWith('lib/')) ? Buffer.from(archive.find(item => item.path === row.destination).base64, 'base64') :
      row.destination.startsWith('public/project-references/') ? execFileSync('git', ['show', `${commit}:${row.source}`], { cwd: repo, maxBuffer: 4_000_000 }) : fs.readFileSync(path.join(root, row.destination));
    assert(actual.equals(execFileSync('git', ['show', `${commit}:${row.source}`], { cwd: repo, maxBuffer: 4_000_000 })));
  }
  const selected = report.sourceUnchanged.map(row => row.source);
  assert(!selected.some(name => name.includes('/tests/') || name.startsWith('docs/') || name.endsWith('.sql') || name.includes('/unused/')));
});
test('dirty tracked content and untracked runtime/config files never change committed upload', () => {
  write('apps/web/app/page.tsx', 'DO NOT PACKAGE THIS DIRTY SOURCE');
  write('apps/web/lib/untracked.ts', 'DO NOT PACKAGE UNTRACKED SOURCE');
  write('.env.local', 'SYNTHETIC_NOT_A_CREDENTIAL=excluded');
  const runResult = run('--commit', commit, '--out', output('dirty'));
  assert.equal(runResult.status, 0, runResult.stderr);
  assert(fs.readFileSync(path.join(output('dirty'), 'upload.files.json')).equals(fs.readFileSync(path.join(output('clean'), 'upload.files.json'))));
  assert.equal(fs.readFileSync(path.join(repo, 'apps/web/app/page.tsx'), 'utf8'), 'DO NOT PACKAGE THIS DIRTY SOURCE');
});
test('CLI requires explicit existing commit and refuses unsupported or repeated arguments without output', () => {
  for (const args of [[], ['--commit', 'HEAD'], ['--commit', '1234567'], ['--commit', '0'.repeat(40)], ['--commit', commit, '--bad'], ['--commit', commit, '--commit', commit]]) {
    const out = output('bad-'+Math.random()); const result = run(...args, '--out', out);
    assert.notEqual(result.status, 0); assert(!fs.existsSync(out));
  }
});
test('unsafe destinations and preexisting directories/symlinks are rejected without touching them', () => {
  assert.throws(() => validateOutput(repo, 'relative'), /absolute/);
  assert.throws(() => validateOutput(repo, path.join(repo, 'output')), /outside/);
  const exists = output('exists'); fs.mkdirSync(exists); fs.writeFileSync(path.join(exists, 'owner-file'), 'preserve');
  assert.throws(() => validateOutput(repo, exists), /already exist/);
  const alias = output('alias'); fs.symlinkSync(repo, alias, 'dir');
  assert.throws(() => validateOutput(repo, path.join(alias, 'new-output')), /outside/);
  const dangling = output('dangling'); fs.symlinkSync(output('absent'), dangling);
  assert.throws(() => validateOutput(repo, dangling), /symlink/);
  assert.equal(fs.readFileSync(path.join(exists, 'owner-file'), 'utf8'), 'preserve');
});
test('refuses to overlay a previous prepared candidate', () => {
  const before = fs.readFileSync(path.join(output('clean'), 'upload.files.json'));
  assert.throws(() => prepareRelease({ cwd: repo, commit, out: output('clean') }), /already exist/);
  assert(before.equals(fs.readFileSync(path.join(output('clean'), 'upload.files.json'))));
});
test('optional files array omits only connector JSON, not the deployable tree', () => {
  const result = run('--commit', commit, '--out', output('no-array'), '--no-files-array');
  assert.equal(result.status, 0, result.stderr);
  assert(!fs.existsSync(path.join(output('no-array'), 'upload.files.json')));
  assert(fs.readFileSync(path.join(output('no-array'), 'packed/apps/web/package.json')).equals(fs.readFileSync(path.join(output('clean'), 'packed/apps/web/package.json'))));
});
test('changed committed media cannot inherit a reviewed asset integrity claim', () => {
  const reader = committedReader(repo, commit); const read = reader.read;
  reader.read = name => name.endsWith('commonwild-concept.png') ? Buffer.from('changed media') : read(name);
  assert.throws(() => planRelease(reader, YAML), /media size changed/);
});
test('rejects a committed runtime symlink or excluded credential path instead of packaging its text', () => {
  const reader = committedReader(repo, commit);
  const symlink = { ...reader, entries: reader.entries.map(row => row.name === 'apps/web/lib/runtime.ts' ? { ...row, mode: '120000' } : row) };
  assert.throws(() => planRelease(symlink, YAML), /regular committed file/);
  const privatePath = { ...reader, entries: [...reader.entries, { name: 'apps/web/lib/.env', mode: '100644', type: 'blob' }] };
  assert.throws(() => planRelease(privatePath, YAML), /Forbidden deployment path/);
});
test('strict connector and unchanged materializer limits reject representative boundary violations', () => {
  const entry = data => ({ file: 'apps/web/file', data, encoding: 'base64' });
  assertTransferLimits([entry('AA==')], Buffer.alloc(1), 1, 1);
  assert.throws(() => assertTransferLimits(Array.from({ length: 300 }, () => entry('')), Buffer.alloc(1), 1, 1), /file-count/);
  assert.throws(() => assertTransferLimits([entry('A'.repeat(3_000_000))], Buffer.alloc(1), 1, 1), /Per-file/);
  assert.throws(() => assertTransferLimits([entry('A'.repeat(2_000_000)), entry('B'.repeat(2_000_000))], Buffer.alloc(1), 1, 1), /Aggregate/);
  assert.throws(() => assertTransferLimits([entry('')], Buffer.alloc(2_000_001), 1, 1), /archive-size/);
  assert.throws(() => assertTransferLimits([entry('')], Buffer.alloc(1), 8_000_001, 1), /decompressed-size/);
  assert.throws(() => assertTransferLimits([entry('')], Buffer.alloc(1), 1, 1001), /source-entry/);
});

test('partial-clone configuration fails before preparation rather than requesting missing objects', () => {
  fixtureGit('config', '--local', 'remote.fixture.promisor', 'true');
  try {
    assert.throws(() => prepareRelease({ cwd: repo, commit, out: output('partial') }), /Partial\/promisor/);
    assert(!fs.existsSync(output('partial')));
  } finally { fixtureGit('config', '--local', '--unset', 'remote.fixture.promisor'); }
});

test('replacement refs cannot substitute another tree for the requested commit', () => {
  write('apps/web/lib/runtime.ts', 'export const substituted = true;\n');
  fixtureGit('add', '--', 'apps/web/lib/runtime.ts');
  fixtureGit('commit', '-m', 'Synthetic alternate runtime for replacement regression');
  const replacement = fixtureGit('rev-parse', 'HEAD').trim();
  fixtureGit('replace', commit, replacement);
  try {
    // Confirm the fixture reproduces Git's default substitution before testing the tool boundary.
    assert.match(fixtureGit('show', `${commit}:apps/web/lib/runtime.ts`), /substituted/);
    const report = prepareRelease({ cwd: repo, commit, out: output('replacement') });
    assert.equal(report.commit, commit);
    assert.equal(Buffer.from(JSON.parse(gunzipSync(fs.readFileSync(path.join(output('replacement'), 'packed/apps/web/workspace-sources.json.gz')))).find(row => row.path === 'lib/runtime.ts').base64, 'base64').toString('utf8'),
      fixtureGit('--no-replace-objects', 'show', `${commit}:apps/web/lib/runtime.ts`));
    assert(fs.readFileSync(path.join(output('replacement'), 'upload.files.json')).equals(fs.readFileSync(path.join(output('clean'), 'upload.files.json'))));
  } finally { fixtureGit('replace', '-d', commit); }
});

test('missing historical baseline cannot silently omit new web or selected-package runtime/configuration', () => {
  for (const source of ['apps/web/middleware.ts', 'apps/web/next.config.mjs', 'packages/server/runtime.js', 'packages/server/generated/schema.json']) {
    write(source, 'SYNTHETIC REQUIRED RUNTIME INPUT');
    fixtureGit('add', '--', source);
    fixtureGit('commit', '-m', 'Synthetic unsupported runtime boundary');
    const candidate = fixtureGit('rev-parse', 'HEAD').trim();
    const out = output('unmapped-' + source.replaceAll('/', '-'));
    try {
      assert.throws(() => prepareRelease({ cwd: repo, commit: candidate, out }), error =>
        error.message.includes(`Unmapped runtime/configuration input: ${source}`));
      assert(!fs.existsSync(out), 'Invalid candidate must fail before any output is created');
    } finally {
      fs.unlinkSync(path.join(repo, source));
      fixtureGit('add', '--', source);
      fixtureGit('commit', '-m', 'Remove synthetic unsupported runtime input');
    }
  }
});

function materializerFixture(name, entries) {
  const directory = output(name); fs.mkdirSync(directory);
  fs.copyFileSync(new URL('./materialize-workspace.mjs', import.meta.url), path.join(directory, 'materialize-workspace.mjs'));
  fs.writeFileSync(path.join(directory, 'workspace-sources.json.gz'), gzipSync(JSON.stringify(entries)));
  // The materializer verifies PNG signatures, byte lengths and digests. These are
  // synthetic bytes for that contract, not an image-decoding or provider test.
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const metadata = assets.map(asset => ({ ...asset, size: png.length, sha256: createHash('sha256').update(png).digest('hex') }));
  fs.writeFileSync(path.join(directory, 'static-assets.json'), JSON.stringify(metadata));
  fs.writeFileSync(path.join(directory, 'mock-fetch.mjs'), `
import fs from 'node:fs';
import assert from 'node:assert/strict';
const metadata = JSON.parse(fs.readFileSync(new URL('./static-assets.json', import.meta.url)));
const expected = new Set(metadata.map(asset => asset.url));
globalThis.fetch = async (url, options) => {
  assert(expected.has(url));
  assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
  fs.appendFileSync(new URL('./fetch-calls.jsonl', import.meta.url), JSON.stringify(url) + '\\n');
  const response = new Response(Uint8Array.from([137,80,78,71,13,10,26,10]), { headers: { 'content-type': 'image/png', 'content-length': '8' } });
  Object.defineProperty(response, 'url', { value: url });
  return response;
};
`);
  const result = spawnSync(process.execPath, ['--import', path.join(directory, 'mock-fetch.mjs'), path.join(directory, 'materialize-workspace.mjs')], {
    cwd: directory, encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH },
  });
  return { directory, result, png };
}

test('actual materializer restores lib and packages byte-exactly using only injected asset responses', () => {
  const sources = new Map([['lib/nested/runtime.ts', Buffer.from('export const value = "preserved \\u0000 bytes";\n')], ['packages/server/src/index.ts', Buffer.from('export const server = true;\n')]]);
  const { directory, result, png } = materializerFixture('materializer-allowed', [...sources].map(([name, bytes]) => ({ path: name, base64: bytes.toString('base64') })));
  assert.equal(result.status, 0, result.stderr);
  for (const [name, bytes] of sources) assert(fs.readFileSync(path.join(directory, name)).equals(bytes));
  for (const asset of assets) assert(fs.readFileSync(path.join(directory, asset.path)).equals(png));
  const calls = fs.readFileSync(path.join(directory, 'fetch-calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(calls.length, 14); assert.equal(new Set(calls).size, 14);
  assert.match(result.stdout, /Restored 2 workspace sources and 14 verified static PNGs/);
});

test('actual materializer rejects traversal, unrelated prefixes and forbidden lib paths before any fetch', () => {
  const invalid = ['lib/../escape.ts', '../escape.ts', '/lib/escape.ts', 'lib\\escape.ts', 'library/runtime.ts', 'app/page.tsx', 'components/View.tsx', 'lib/.env.local', 'lib/node_modules/index.ts', 'lib/tests/check.ts', 'lib/query.sql'];
  for (const [index, name] of invalid.entries()) {
    const { directory, result } = materializerFixture('materializer-invalid-' + index, [{ path: name, base64: Buffer.from('must not write').toString('base64') }]);
    assert.notEqual(result.status, 0, name);
    assert.match(result.stderr, /Invalid workspace source entry/, name);
    assert(!fs.existsSync(path.join(directory, 'fetch-calls.jsonl')), 'Invalid archive must not start a fetch: ' + name);
    assert(!fs.existsSync(path.join(directory, 'public')), 'Invalid archive must not write assets');
  }
  assert(!fs.existsSync(output('escape.ts')));
});


test('historical comparison excludes only exact environment example, not local environment siblings', () => {
  const local = path.join(sandbox, 'environment-history'); fs.mkdirSync(local);
  const localGit = (...args) => execFileSync('git', ['-c', 'user.name=Release Tool Fixture', '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: local, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  localGit('-c', 'init.defaultBranch=fixture', 'init'); localGit('commit', '--allow-empty', '-m', 'Synthetic baseline');
  const baseline = localGit('rev-parse', 'HEAD').trim();
  fs.writeFileSync(path.join(local, '.env.example'), 'EXAMPLE_SETTING=placeholder\n');
  localGit('add', '.env.example'); localGit('commit', '-m', 'Synthetic example documentation');
  const example = localGit('rev-parse', 'HEAD').trim();
  const comparison = baselineDelta(committedReader(local, example), [], baseline);
  assert.deepEqual(comparison.changes, [{ status: 'A', source: '.env.example', disposition: 'documented environment placeholders excluded' }]);
  for (const name of ['.env.local', '.env', '.env.example.local']) {
    fs.writeFileSync(path.join(local, name), 'SYNTHETIC_FORBIDDEN_SETTING=excluded\n');
    localGit('add', name); localGit('commit', '-m', 'Synthetic forbidden sibling');
    const candidate = localGit('rev-parse', 'HEAD').trim();
    assert.throws(() => baselineDelta(committedReader(local, candidate), [], example), error => error.message.includes('Unaccounted committed delta from optional R24 baseline: ' + name));
    fs.unlinkSync(path.join(local, name)); localGit('add', name); localGit('commit', '-m', 'Remove synthetic sibling');
  }
});
