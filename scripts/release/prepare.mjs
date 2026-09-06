#!/usr/bin/env node
import { prepareRelease } from './prepare-lib.mjs';

const usage = 'Usage: node scripts/release/prepare.mjs --commit <full40sha> --out <new-absolute-directory> [--no-files-array]';
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') { console.log(usage); process.exit(0); }
  const options = { filesArray: true };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (seen.has(flag)) throw new Error(`Repeated option ${flag}`); seen.add(flag);
    if (flag === '--no-files-array') options.filesArray = false;
    else if (flag === '--commit' || flag === '--out') {
      const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
      options[flag.slice(2)] = value;
    } else throw new Error(`Unknown option ${flag}`);
  }
  if (!options.commit || !options.out) throw new Error(usage);
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node 22 or newer is required');
  const report = prepareRelease(options);
  console.log(JSON.stringify({ status: 'PREPARED_ONLY', commit: report.commit, sourceFiles: report.sourceUnchanged.length, assets: report.staticAssets.length,
    files: report.upload.fileCount, filesObjectBytes: report.upload.serializedFilesObjectBytes, deploymentInput: `${options.out}/packed`, rootDirectory: 'apps/web',
    baseline: report.baselineComparison.status, networkPerformed: false, deploymentPerformed: false }, null, 2));
} catch (error) { console.error(`Release preparation failed: ${error.message}`); process.exitCode = 1; }
