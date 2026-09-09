import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export const DEPLOYED_R24 = '1069ac8ce1fbbb6aae73700e3e5bec89fbbdfe0a';
export const LIMITS = Object.freeze({ files: 300, total: 4_000_000, entry: 3_000_000, archive: 2_000_000, expanded: 8_000_000, sources: 1000 });
const CONFIGURATION = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tailwind.config.ts'];
const CONFIGURATION_INPUTS = new Set(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'apps/web/package.json', 'apps/web/tsconfig.json', 'apps/web/tailwind.config.ts']);
const WEB_CONFIG = new Set(['apps/web/next-env.d.ts', 'apps/web/next.config.ts', 'apps/web/postcss.config.mjs', 'apps/web/instrumentation.ts']);
const REVIEWED_WEB_E2E = new Set(['apps/web/e2e/smoke.spec.ts', 'apps/web/e2e/workspace-recovery.spec.ts', 'apps/web/e2e/project-needs.spec.ts']);
const FORBIDDEN = /(^|\/)(?:\.env[^/]*|\.data|\.git|node_modules|tests?)(\/|$)|\.(?:sql|log)$/;
const readBundledAssets = () => JSON.parse(fs.readFileSync(new URL('./static-assets.json', import.meta.url), 'utf8'));

function git(cwd, ...args) {
  const offline = ['-c', 'protocol.allow=never', ...['http', 'https', 'ssh', 'git', 'file', 'ext'].flatMap(protocol => ['-c', `protocol.${protocol}.allow=never`])];
  return execFileSync('git', ['--no-replace-objects', ...offline, ...args], { cwd, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' } });
}
function inside(parent, child) { const relative = path.relative(parent, child); return relative === '' || (!relative.startsWith('..'+path.sep) && relative !== '..' && !path.isAbsolute(relative)); }
function safeSource(name) {
  return typeof name === 'string' && name.length > 0 && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name &&
    !/[\\\0?#%:]/.test(name) && !name.split('/').some(part => part === '.' || part === '..') && !FORBIDDEN.test(name);
}
export function validateOutput(repo, out) {
  assert(typeof out === 'string' && path.isAbsolute(out) && path.resolve(out) === out, '--out must be a normalized absolute path');
  assert(!fs.existsSync(out), 'Output must not already exist; refusing to overlay files');
  // lstat also detects a dangling symlink, which existsSync intentionally does not.
  try { fs.lstatSync(out); assert.fail('Output must not be an existing symlink'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const parent = fs.realpathSync(path.dirname(out));
  assert(fs.statSync(parent).isDirectory(), 'Output parent must be an existing directory');
  const actual = path.join(parent, path.basename(out));
  assert(!inside(fs.realpathSync(repo), actual), 'Output must be outside the source repository');
  return actual;
}
export function committedReader(cwd, commit) {
  assert(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit), '--commit must be an explicit full lowercase 40-hex commit');
  const repo = git(cwd, 'rev-parse', '--show-toplevel').toString().trim();
  let partialConfiguration;
  try { partialConfiguration = git(repo, 'config', '--local', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.promisor)$'); }
  catch (error) { if (error.status !== 1) throw error; }
  assert(!partialConfiguration?.length, 'Partial/promisor clones are not supported for offline preparation; use a full local clone');
  assert.equal(git(repo, 'rev-parse', '--verify', `${commit}^{commit}`).toString().trim(), commit, 'Commit object does not match the explicit input');
  const entries = git(repo, 'ls-tree', '-r', '-z', commit).toString().split('\0').filter(Boolean).map(line => {
    const tab = line.indexOf('\t');
    const [mode, type] = line.slice(0, tab).split(' ');
    return { mode, type, name: line.slice(tab + 1) };
  });
  return { repo, commit, entries, read: name => git(repo, 'show', `${commit}:${name}`) };
}
export function loadYaml(repo) {
  // yaml is already pinned transitively by this workspace. No download or install is performed here.
  const require = createRequire(path.join(repo, 'package.json'));
  for (const location of [path.join(repo, 'node_modules/.pnpm/node_modules/yaml'), path.join(repo, 'node_modules/yaml')]) {
    try { return require(location); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Install the repository dependencies with corepack pnpm install --frozen-lockfile before preparing (locked yaml dependency unavailable)');
}
export function assertTransferLimits(files, archive, expandedBytes, sourceCount) {
  const serialized = JSON.stringify(files);
  const serializedFilesObjectBytes = Buffer.byteLength(JSON.stringify({ files }));
  const sizes = files.map(file => ({ file: file.file, dataBytes: Buffer.byteLength(file.data), serializedBytes: Buffer.byteLength(JSON.stringify(file)) }));
  assert(files.length < LIMITS.files, 'Connector file-count limit exceeded');
  assert(sizes.every(row => row.dataBytes < LIMITS.entry && row.serializedBytes < LIMITS.entry), 'Per-file connector limit exceeded');
  assert(serializedFilesObjectBytes < LIMITS.total, 'Aggregate connector files-object limit exceeded');
  assert(sourceCount <= LIMITS.sources, 'Materializer source-entry limit exceeded');
  assert(expandedBytes <= LIMITS.expanded, 'Materializer decompressed-size limit exceeded');
  assert(archive.length <= LIMITS.archive, 'Materializer archive-size limit exceeded');
  return { serialized, upload: { fileCount: files.length, serializedFilesObjectBytes, serializedFilesArrayBytes: Buffer.byteLength(serialized), aggregateDataBytes: sizes.reduce((n, row) => n + row.dataBytes, 0), files: sizes } };
}

/** Pure packaging plan over an immutable tree reader; assetManifest injection is for local fixtures, never a CLI option. */
export function planRelease(reader, YAML, assetManifest = readBundledAssets()) {
  const { read, entries } = reader;
  const all = entries.map(row => row.name);
  const json = name => JSON.parse(read(name));
  const rootManifest = json('package.json');
  const webManifest = json('apps/web/package.json');
  const manifest = { ...webManifest, packageManager: rootManifest.packageManager,
    engines: webManifest.engines ?? rootManifest.engines, pnpm: rootManifest.pnpm,
    devDependencies: { ...rootManifest.devDependencies, ...webManifest.devDependencies } };
  const manifests = new Map();
  for (const name of all.filter(name => /^packages\/[^/]+\/package\.json$/.test(name))) {
    const value = json(name); assert(!manifests.has(value.name), `Duplicate workspace package ${value.name}`);
    manifests.set(value.name, { name, value });
  }
  const packagePaths = new Set();
  function includeWorkspaceDependencies(value) {
    for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, version] of Object.entries(value[group] ?? {})) {
        if (!version.startsWith('workspace:')) continue;
        const entry = manifests.get(name); assert(entry, `Unknown workspace dependency ${name}`);
        const directory = path.posix.dirname(entry.name);
        if (!packagePaths.has(directory)) { packagePaths.add(directory); includeWorkspaceDependencies(entry.value); }
      }
    }
  }
  includeWorkspaceDependencies(manifest);
  const paths = all.filter(name => name === 'tsconfig.base.json' || WEB_CONFIG.has(name) ||
    /^apps\/web\/(?:app|components|lib|public)\//.test(name) || [...packagePaths].some(directory =>
      name === `${directory}/package.json` || name.startsWith(`${directory}/src/`) ||
      (directory === 'packages/eslint-config' && name === `${directory}/eslint.config.js`)));
  const selected = new Set(paths);
  // Account for the entire current runtime boundary, even without the optional historical baseline.
  // Unknown files fail closed: new middleware/configuration/package layouts need a mapping review.
  const runtimeInventory = [];
  for (const source of all) {
    const directory = source.startsWith('apps/web/') ? 'apps/web' : [...packagePaths].find(directory => source.startsWith(directory + '/'));
    if (!directory) continue;
    const relative = source.slice(directory.length + 1);
    let disposition = selected.has(source) ? 'mapped exact source' : CONFIGURATION_INPUTS.has(source) ? 'documented configuration transformation' : null;
    if (!disposition) {
      if (/^tests?\//.test(relative) || REVIEWED_WEB_E2E.has(source)) disposition = 'test excluded';
      else if (/^(?:README|AGENTS|CHANGELOG|LICENSE)(?:\.md|\.txt)?$/.test(relative) || /^docs\/.*\.md$/.test(relative)) disposition = 'repository documentation excluded';
      else if (relative === 'vitest.config.ts' || source === 'apps/web/playwright.config.ts') disposition = 'test configuration excluded';
      else if (directory !== 'apps/web' && relative === 'tsconfig.json') disposition = 'workspace typecheck configuration excluded after flattening';
      else if (source === 'packages/db/drizzle.config.ts' || source === 'packages/db/eslint.config.js') disposition = 'database development tooling excluded';
      else if (directory === 'packages/db' && /^migrations\/[^/]+\.sql$/.test(relative)) disposition = 'external migration excluded';
    }
    assert(disposition, `Unmapped runtime/configuration input: ${source}; explicit mapping review required`);
    runtimeInventory.push({ source, disposition });
  }
  for (const entry of entries.filter(entry => selected.has(entry.name))) {
    assert(safeSource(entry.name), `Forbidden deployment path ${entry.name}`);
    assert(entry.type === 'blob' && ['100644', '100755'].includes(entry.mode), `Runtime input must be a regular committed file: ${entry.name}`);
  }
  const mapped = paths.map(source => ({ source, destination: source.startsWith('apps/web/') ? source.slice(9) : source }));
  assert.equal(new Set(mapped.map(row => row.destination)).size, mapped.length);
  const flat = new Map(mapped.map(row => [row.destination, read(row.source)]));
  flat.set('package.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  const originalLock = YAML.parse(read('pnpm-lock.yaml').toString());
  const lock = structuredClone(originalLock);
  const rootImporter = lock.importers['.'], webImporter = lock.importers['apps/web'];
  assert(rootImporter && webImporter, 'Expected root and apps/web lockfile importers');
  lock.importers['.'] = { ...webImporter, devDependencies: { ...rootImporter.devDependencies, ...webImporter.devDependencies } };
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const item of Object.values(lock.importers['.'][group] ?? {})) {
      if (item.version?.startsWith('link:../../')) item.version = 'link:' + item.version.slice(11);
    }
  }
  for (const name of Object.keys(lock.importers)) if (name !== '.' && !packagePaths.has(name)) delete lock.importers[name];
  assert.deepEqual(lock.packages, originalLock.packages); assert.deepEqual(lock.snapshots, originalLock.snapshots);
  flat.set('pnpm-lock.yaml', Buffer.from(YAML.stringify(lock)));
  flat.set('pnpm-workspace.yaml', Buffer.from("packages:\n  - 'packages/*'\n"));
  const ts = json('apps/web/tsconfig.json'); ts.extends = './tsconfig.base.json'; ts.exclude.push('packages');
  flat.set('tsconfig.json', Buffer.from(JSON.stringify(ts, null, 2) + '\n'));
  const tailwind = read('apps/web/tailwind.config.ts').toString(); assert(tailwind.includes('../../packages/ui/src'));
  flat.set('tailwind.config.ts', Buffer.from(tailwind.replace('../../packages/ui/src', './packages/ui/src')));

  const assetRows = mapped.filter(row => /^public\/project-references\/[a-z0-9-]+-concept\.png$/.test(row.destination));
  assert.equal(assetRows.length, 14, 'Expected fourteen committed concept images');
  assert.equal(assetManifest.length, 14, 'Expected fourteen reviewed asset records');
  const metadata = new Map(assetManifest.map(asset => [asset.path, asset])); assert.equal(metadata.size, 14);
  const assets = assetRows.map(row => {
    const accepted = metadata.get(row.destination); assert(accepted, `Unreviewed media path ${row.destination}`);
    const bytes = flat.get(row.destination);
    assert.equal(bytes.length, accepted.size, `Reviewed media size changed: ${row.destination}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), accepted.sha256, `Reviewed media bytes changed: ${row.destination}`);
    assert(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'Invalid PNG signature');
    return { ...accepted };
  });
  const assetPaths = new Set(assets.map(row => row.path));
  const workspace = [], packed = new Map();
  for (const name of [...mapped.map(row => row.destination), ...CONFIGURATION].sort()) {
    const bytes = flat.get(name);
    if (assetPaths.has(name)) continue;
    if (name.startsWith('packages/') || name.startsWith('lib/')) workspace.push({ path: name, base64: bytes.toString('base64') });
    else packed.set(name, bytes);
  }
  const workspaceJson = JSON.stringify(workspace);
  const archive = gzipSync(workspaceJson, { level: 9 });
  packed.set('workspace-sources.json.gz', archive);
  packed.set('static-assets.json', Buffer.from(JSON.stringify(assets, null, 2) + '\n'));
  packed.set('materialize-workspace.mjs', fs.readFileSync(new URL('./materialize-workspace.mjs', import.meta.url)));
  const files = [...packed].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, bytes]) => ({ file: `apps/web/${name}`, data: bytes.toString('base64'), encoding: 'base64' }));
  const { serialized, upload } = assertTransferLimits(files, archive, Buffer.byteLength(workspaceJson), workspace.length);
  // Reconstruct the actual archive/inline transfer in memory and compare every selected committed source.
  const reconstructed = new Map(files.map(file => [file.file.slice(9), Buffer.from(file.data, 'base64')]));
  for (const entry of JSON.parse(gunzipSync(reconstructed.get('workspace-sources.json.gz'), { maxOutputLength: LIMITS.expanded }).toString())) {
    assert(safeSource(entry.path) && (entry.path.startsWith('packages/') || entry.path.startsWith('lib/')));
    reconstructed.set(entry.path, Buffer.from(entry.base64, 'base64'));
  }
  for (const row of mapped) {
    const actual = assetPaths.has(row.destination) ? flat.get(row.destination) : reconstructed.get(row.destination);
    assert(actual?.equals(read(row.source)), `Reconstructed source differs: ${row.source}`);
  }
  for (const name of CONFIGURATION) assert(reconstructed.get(name)?.equals(flat.get(name)), `Transformed transfer differs: ${name}`);
  return { packed, serialized, report: { commit: reader.commit, sourceUnchanged: mapped, configurationOnly: CONFIGURATION,
    runtimeInventory, workspacePackages: [...packagePaths].sort(), workspaceSourceCount: workspace.length, staticAssets: assets,
    sourceVerification: { exactSourceFiles: mapped.length, exactAssets: assets.length, transformations: CONFIGURATION.length, result: 'PASS_LOCAL_RECONSTRUCTION_NO_NETWORK' },
    materializerLimits: { workspaceEntries: workspace.length, workspaceArchiveBytes: archive.length, workspaceExpandedBytes: Buffer.byteLength(workspaceJson) }, upload,
    omittedSql: 'SQL stays in Git; the release operator owns required external migrations and DATABASE_MIGRATIONS_MODE=external.',
    commands: { deploymentInput: 'packed', rootDirectory: 'apps/web', install: 'node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile', build: 'corepack pnpm build', outputDirectory: '.next', framework: 'nextjs', nodeVersion: '22.x' } } };
}
export function baselineDelta(reader, mapped, baseline = DEPLOYED_R24) {
  try { git(reader.repo, 'cat-file', '-e', `${baseline}^{commit}`); }
  catch { return { baseline, status: 'NOT_AVAILABLE_IN_LOCAL_HISTORY', changes: [] }; }
  const sourceSet = new Set(mapped.map(row => row.source));
  const config = CONFIGURATION_INPUTS;
  // Separate investor presentation and a historical deterministic fixture; never web deployment input.
  const presentation = new Set(['pitch/index.html', 'pitch/demo-model.js']);
  const historicalFixture = '.codex/handoff/tanduna-2026-09-04/edge-lease-delivery-pair2.json';
  // Reviewed PR4 and PR22 changes to independently deployed/executed surfaces. Exact paths
  // only: this is not permission to omit new edge, Rust, or web configuration.
  const nonWebRuntime = new Set([
    'apps/edge/src/api.ts', 'apps/edge/src/events.ts',
    'crates/codex-adapter/src/lib.rs', 'crates/runner-cli/src/main.rs',
    'crates/runner-core/src/engine.rs', 'crates/runner-core/src/tests.rs',
    'apps/runner-desktop/src-tauri/src/lib.rs', 'apps/runner-desktop/src-tauri/src/main.rs',
  ]);
  const tokens = git(reader.repo, 'diff', '--no-renames', '--name-status', '-z', baseline, reader.commit).toString().split('\0');
  const changes = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const status = tokens[i], source = tokens[i + 1];
    let disposition = status === 'D' ? 'deleted committed source' : sourceSet.has(source) ? 'mapped exact source' : config.has(source) ? 'documented configuration transformation' :
      (/\/tests?\//.test(source) || REVIEWED_WEB_E2E.has(source)) ? 'test excluded' : source.endsWith('.sql') ? 'external migration excluded' :
      /^(?:docs|\.planning)\//.test(source) || /^[^/]+\.md$/.test(source) ? 'repository documentation excluded' : source.startsWith('scripts/release/') ? 'local release tooling excluded' :
      source === '.env.example' ? 'documented environment placeholders excluded' :
      source === 'scripts/roadmap-status.mjs' ? 'local roadmap documentation tooling excluded' :
      source === 'apps/web/playwright.config.ts' ? 'test configuration excluded' :
      source === 'crates/runner-core/README.md' ? 'repository documentation excluded' :
      presentation.has(source) ? 'separate investor presentation excluded' : source === historicalFixture ? 'historical deterministic runner fixture excluded' :
      source === '.github/workflows/ci.yml' ? 'repository CI workflow excluded' :
      nonWebRuntime.has(source) ? 'reviewed edge or Rust surface excluded from web deployment' : null;
    assert(disposition, `Unaccounted committed delta from optional R24 baseline: ${source}`);
    changes.push({ status, source, disposition });
  }
  return { baseline, status: 'COMPARED', changes };
}
export function prepareRelease({ cwd = process.cwd(), commit, out, filesArray = true }) {
  const reader = committedReader(cwd, commit);
  const target = validateOutput(reader.repo, out);
  const plan = planRelease(reader, loadYaml(reader.repo));
  plan.report.baselineComparison = baselineDelta(reader, plan.report.sourceUnchanged);
  // Create only after all source, metadata, transformations, limits and optional delta checks pass.
  fs.mkdirSync(target);
  for (const [name, bytes] of plan.packed) {
    const destination = path.join(target, 'packed/apps/web', name);
    fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, bytes, { flag: 'wx' });
  }
  if (filesArray) fs.writeFileSync(path.join(target, 'upload.files.json'), plan.serialized, { flag: 'wx' });
  fs.writeFileSync(path.join(target, 'mapping.json'), JSON.stringify(plan.report, null, 2) + '\n', { flag: 'wx' });
  return plan.report;
}
