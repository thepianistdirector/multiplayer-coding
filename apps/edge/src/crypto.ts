import { canonicalize } from './canonical.ts';

export const MOCK_PLATFORM_SEED_HEX =
  '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
export const MOCK_PLATFORM_PUBLIC_KEY_HEX =
  'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';

const PKCS8_PREFIX = hexToBytes('302e020100300506032b657004220420');

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPairingCode(code: string): Promise<string> {
  return sha256Hex(`pairing:${normalizePairingCode(code)}`);
}

export async function hashLeaseToken(token: string): Promise<string> {
  return sha256Hex(`lease:${token}`);
}

export async function hashRunnerToken(token: string): Promise<string> {
  return sha256Hex(`runner:${token}`);
}

export function normalizePairingCode(code: string): string {
  return code.replace(/-/g, '').toUpperCase();
}

export async function digestPayload(value: unknown): Promise<string> {
  return sha256Hex(canonicalize(value));
}

export async function signPayload(
  payload: unknown,
  seedHex = MOCK_PLATFORM_SEED_HEX,
  publicKeyHex = MOCK_PLATFORM_PUBLIC_KEY_HEX,
): Promise<{ digestSha256: string; signatureHex: string; publicKeyHex: string; signedAt: string }> {
  const canonical = canonicalize(payload);
  const digestSha256 = await sha256Hex(canonical);
  const key = await importSigningKey(seedHex);
  const signature = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(canonical));
  const normalizedPublicKeyHex = normalizeEd25519KeyHex(publicKeyHex, 'public key');
  const verifyingKey = await importVerifyingKey(normalizedPublicKeyHex);
  const verified = await crypto.subtle.verify(
    'Ed25519',
    verifyingKey,
    signature,
    new TextEncoder().encode(canonical),
  );
  if (!verified) {
    throw new Error('configured Ed25519 signing seed and public key do not match');
  }
  return {
    digestSha256,
    signatureHex: bytesToHex(new Uint8Array(signature)),
    publicKeyHex: normalizedPublicKeyHex,
    signedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

export async function verifyPayload(
  payload: unknown,
  signatureHex: string,
  publicKeyHex = MOCK_PLATFORM_PUBLIC_KEY_HEX,
): Promise<boolean> {
  const canonical = canonicalize(payload);
  const key = await importVerifyingKey(publicKeyHex);
  return crypto.subtle.verify(
    'Ed25519',
    key,
    hexToBytes(signatureHex),
    new TextEncoder().encode(canonical),
  );
}

export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function newUuidV4(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function importSigningKey(seedHex: string): Promise<CryptoKey> {
  const pkcs8 = concat(PKCS8_PREFIX, hexToBytes(normalizeEd25519KeyHex(seedHex, 'signing seed')));
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
}

async function importVerifyingKey(publicHex: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    hexToBytes(normalizeEd25519KeyHex(publicHex, 'public key')),
    { name: 'Ed25519' },
    false,
    ['verify'],
  );
}

function normalizeEd25519KeyHex(value: string, label: string): string {
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} must be exactly 64 hexadecimal characters`);
  }
  return value.toLowerCase();
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    throw new Error('invalid hex');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
