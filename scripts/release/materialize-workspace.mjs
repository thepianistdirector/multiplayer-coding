import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const root = new URL('./', import.meta.url);
const seen = new Set();
const safePath = value => typeof value === 'string' && value.length > 0 &&
  !path.posix.isAbsolute(value) && path.posix.normalize(value) === value &&
  !/[\\\0?#%:]/.test(value) && !value.split('/').some(part => part === '..' || part === '.') &&
  !/(^|\/)(?:\.env[^/]*|\.data|\.git|node_modules|tests?)(\/|$)/.test(value) &&
  !/\.(?:sql|log)$/.test(value);
const compressed = await readFile(new URL('workspace-sources.json.gz', root));
if (compressed.length > 2_000_000) throw new Error('Workspace archive exceeds size limit');
const entries = JSON.parse(gunzipSync(compressed, { maxOutputLength: 8_000_000 }).toString('utf8'));
if (!Array.isArray(entries) || entries.length > 1000) throw new Error('Invalid workspace archive');
for (const entry of entries) {
  if (!safePath(entry.path) || !(entry.path.startsWith('packages/') || entry.path.startsWith('lib/')) || seen.has(entry.path) ||
      typeof entry.base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(entry.base64)) {
    throw new Error('Invalid workspace source entry');
  }
  seen.add(entry.path);
  const target = new URL(entry.path, root);
  await mkdir(new URL('./', target), { recursive: true });
  await writeFile(target, Buffer.from(entry.base64, 'base64'));
}

const assets = JSON.parse(await readFile(new URL('static-assets.json', root), 'utf8'));
if (!Array.isArray(assets) || assets.length !== 14) throw new Error('Expected fourteen static assets');
const originals = new Set(['commonwild', 'lore-commons', 'motion-foundry', 'patchwork-studio']);
const frontier = new Map([
  ['compute-commons', '34b46b41e31d1371b757a513fa681d6763eb66e4'],
  ['context-harbor', '0c819a7494881f6bb9f792096bb4a0ad837b69a2'],
  ['drift-concord', '9c33d1f588ae2d30f0554158858ed72321f81073'],
  ['folio-commons', '5106bd3eb7d85bb41e145256d9c9d6783dc8ad0e'],
  ['intent-relay', '7e97ea3af469bfabe6bd4b5791b64cc448a839c0'],
  ['manyfold-lands', '1d8e0b7cbabe0516f2a54ce8ab48f6d463e947f5'],
  ['matter-commons', '778607d04e95fc2228fd4a08059aa652792f9124'],
  ['rehearsal-worlds', 'efd4adfd2d2756cdd18b70ce2b4abaf3b67e3de5'],
  ['renewal-engine', 'f434e00913f5df6c78721300ca68625401d87a41'],
  ['wonder-relay', '4259163429c2a33becd7525137dc821799f1b9c7'],
]);
for (const asset of assets) {
  const match = typeof asset.path === 'string' && /^public\/project-references\/([a-z0-9-]+)-concept\.png$/.exec(asset.path);
  const slug = match?.[1];
  const expectedUrl = originals.has(slug)
    ? `https://tanduna.com/project-references/${slug}-concept.png`
    : frontier.has(slug)
      ? `https://raw.githubusercontent.com/thepianistdirector/${slug}/${frontier.get(slug)}/assets/vision-concept.png`
      : null;
  if (!expectedUrl || asset.url !== expectedUrl || seen.has(asset.path) ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 3_000_000 ||
      typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) {
    throw new Error('Invalid static asset entry');
  }
  seen.add(asset.path);
}

async function downloadAsset(asset) {
  const signal = AbortSignal.timeout(30_000);
  const response = await fetch(asset.url, {
    method: 'GET', redirect: 'error', credentials: 'omit', signal,
    headers: { Accept: 'image/png' },
  });
  if (response.status !== 200 || response.url !== asset.url ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'image/png' || !response.body) {
    await response.body?.cancel();
    throw new Error(`Static asset response rejected: ${asset.path}`);
  }
  const statedSize = response.headers.get('content-length');
  if (statedSize !== null && (!/^\d+$/.test(statedSize) || Number(statedSize) !== asset.size)) {
    await response.body.cancel();
    throw new Error(`Static asset length rejected: ${asset.path}`);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > asset.size) throw new Error(`Static asset exceeds expected size: ${asset.path}`);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, length);
  if (length !== asset.size || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
      createHash('sha256').update(bytes).digest('hex') !== asset.sha256) {
    throw new Error(`Static asset content mismatch: ${asset.path}`);
  }
  return { path: asset.path, bytes };
}

// Download with at most three requests in flight. Write no media until all fourteen verify.
const verified = [];
for (let offset = 0; offset < assets.length; offset += 3) {
  const results = await Promise.allSettled(assets.slice(offset, offset + 3).map(downloadAsset));
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
  verified.push(...results.map(result => result.value));
}
for (const asset of verified) {
  const target = new URL(asset.path, root);
  await mkdir(new URL('./', target), { recursive: true });
  await writeFile(target, asset.bytes);
}
console.log(`Restored ${entries.length} workspace sources and ${verified.length} verified static PNGs.`);
