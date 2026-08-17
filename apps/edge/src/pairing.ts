import { hashPairingCode, hashRunnerToken, newUuidV4, normalizePairingCode, randomHex } from './crypto.ts';
import type { DeviceMetadata, PairingRecord, RunnerKind, RunnerRecord } from './types.ts';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_STARTS_PER_WINDOW = 20;
const MAX_FAILED_COMPLETES = 8;
const WINDOW_MS = 10 * 60 * 1000;

export class PairingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'PairingError';
  }
}

export interface PairingStore {
  getById(pairingId: string): PairingRecord | undefined;
  getByCodeHash(codeHash: string): PairingRecord | undefined;
  put(record: PairingRecord): void;
  bumpRate(key: string, now: number): number;
}

export function generatePairingCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) {
    out += ALPHABET[(byte ?? 0) % ALPHABET.length];
  }
  return out;
}

export async function startPairing(
  store: PairingStore,
  input: { ownerId: string; kind: RunnerKind; clientKey: string; now?: number },
): Promise<{ pairingId: string; code: string; expiresAt: string }> {
  const now = input.now ?? Date.now();
  const starts = store.bumpRate(`start:${input.clientKey}`, now);
  if (starts > MAX_STARTS_PER_WINDOW) {
    throw new PairingError('pairing rate limit exceeded', 429, 'RATE_LIMIT');
  }
  const code = generatePairingCode();
  const record: PairingRecord = {
    pairingId: newUuidV4(),
    codeHash: await hashPairingCode(code),
    ownerId: input.ownerId,
    kind: input.kind,
    status: 'PENDING',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + CODE_TTL_MS).toISOString(),
  };
  store.put(record);
  return { pairingId: record.pairingId, code, expiresAt: record.expiresAt };
}

export async function completePairing(
  store: PairingStore,
  input: {
    code: string;
    publicKeyHex: string;
    device: DeviceMetadata;
    clientKey: string;
    now?: number;
  },
): Promise<{ credential: Omit<RunnerRecord, 'tokenHash'>; runnerToken: string; runnerId: string }> {
  const now = input.now ?? Date.now();
  const code = normalizePairingCode(input.code);
  if (!/^[A-Z2-9]{8}$/.test(code)) {
    store.bumpRate(`fail:${input.clientKey}`, now);
    throw new PairingError('invalid pairing code', 400, 'INVALID_INPUT');
  }
  const codeHash = await hashPairingCode(code);
  const record = store.getByCodeHash(codeHash);
  if (!record) {
    if (store.bumpRate(`fail:${input.clientKey}`, now) > MAX_FAILED_COMPLETES) {
      throw new PairingError('pairing rate limit exceeded', 429, 'RATE_LIMIT');
    }
    throw new PairingError('pairing code not found', 404, 'NOT_FOUND');
  }
  if (record.status !== 'PENDING') {
    throw new PairingError('pairing code already used', 409, 'CONFLICT');
  }
  if (Date.parse(record.expiresAt) <= now) {
    record.status = 'EXPIRED';
    store.put(record);
    throw new PairingError('pairing code expired', 410, 'EXPIRED');
  }
  if (!/^[0-9a-f]{64}$/i.test(input.publicKeyHex)) {
    throw new PairingError('invalid public key', 400, 'INVALID_INPUT');
  }

  const runnerId = newUuidV4();
  const runnerToken = randomHex(32);
  record.status = 'COMPLETED';
  record.runnerId = runnerId;
  record.publicKeyHex = input.publicKeyHex.toLowerCase();
  store.put(record);

  const credential: Omit<RunnerRecord, 'tokenHash'> = {
    runnerId,
    ownerId: record.ownerId,
    kind: record.kind,
    publicKeyHex: record.publicKeyHex,
    status: 'ONLINE',
    lastSeenAt: new Date(now).toISOString(),
    paused: false,
    createdAt: new Date(now).toISOString(),
  };
  void input.device;
  return { credential, runnerToken, runnerId };
}

export async function consumePairing(store: PairingStore, pairingId: string): Promise<void> {
  const record = store.getById(pairingId);
  if (record && record.status === 'COMPLETED') {
    record.status = 'CONSUMED';
    store.put(record);
  }
}

export function pairingStatus(store: PairingStore, pairingId: string, now = Date.now()): PairingRecord {
  const record = store.getById(pairingId);
  if (!record) {
    throw new PairingError('pairing not found', 404, 'NOT_FOUND');
  }
  if (record.status === 'PENDING' && Date.parse(record.expiresAt) <= now) {
    record.status = 'EXPIRED';
    store.put(record);
  }
  return record;
}

export async function runnerTokenHash(token: string): Promise<string> {
  return hashRunnerToken(token);
}

export function windowExpired(last: number, now: number): boolean {
  return now - last > WINDOW_MS;
}
