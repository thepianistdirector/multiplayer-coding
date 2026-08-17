export type RunnerKind = 'PERSONAL' | 'PROJECT';
export type RunnerStatus =
  | 'PAIRING'
  | 'ONLINE'
  | 'BUSY'
  | 'DEGRADED'
  | 'OFFLINE'
  | 'REVOKED'
  | 'UPDATE_REQUIRED';

export type PairingStatus = 'PENDING' | 'COMPLETED' | 'EXPIRED' | 'CONSUMED';

export interface DeviceMetadata {
  os: string;
  arch: string;
  runnerVersion: string;
}

export interface PairingRecord {
  pairingId: string;
  codeHash: string;
  ownerId: string;
  kind: RunnerKind;
  status: PairingStatus;
  createdAt: string;
  expiresAt: string;
  runnerId?: string;
  publicKeyHex?: string;
}

export interface RunnerRecord {
  runnerId: string;
  ownerId: string;
  kind: RunnerKind;
  publicKeyHex: string;
  tokenHash: string;
  status: RunnerStatus;
  lastSeenAt: string;
  paused: boolean;
  createdAt: string;
}

export interface ExecutionManifest {
  protocolVersion: number;
  manifestId: string;
  manifestVersion: number;
  taskId: string;
  taskRevisionId: string;
  taskRevisionHash: string;
  projectId: string;
  repository: {
    host: string;
    owner: string;
    name: string;
    installationId?: string;
  };
  baseSha: string;
  allowedPaths: string[];
  prohibitedPaths: string[];
  requiredTests: string[];
  commandPolicy: { allowedCategories: string[] };
  networkPolicy: { mode: string; allowlistedDomains: string[] };
  filesystemMode: string;
  secretRefs: Array<{ id: string; purpose: string }>;
  maxWallClockSeconds: number;
  maxAttempts: number;
  checkpointIntervalSeconds: number;
  expectedArtifacts: string[];
  authorizingUserId: string;
  acceptedPledgeId: string;
  createdAt: string;
  deployAllowed: boolean;
  autoMerge: boolean;
}

export interface SignedManifest {
  payload: ExecutionManifest;
  digestSha256: string;
  signatureHex: string;
  publicKeyHex: string;
  signedAt: string;
}

export interface ExecutionLease {
  leaseId: string;
  runnerId: string;
  pledgeId: string;
  runId: string;
  manifestId: string;
  manifestDigest: string;
  tokenHash: string;
  issuedAt: string;
  claimBy: string;
  expiresAt: string;
  revoked: boolean;
  claimed: boolean;
  encryptedSecrets: Array<{
    secretRefId: string;
    ciphertextHex: string;
    nonceHex: string;
    alg: string;
  }>;
}

export interface LeaseRecord extends ExecutionLease {
  signedManifest: SignedManifest;
}

export interface EventEnvelope {
  protocolVersion: number;
  eventId: string;
  type: string;
  projectId: string;
  runId?: string;
  runnerId?: string;
  sequence?: number;
  occurredAt: string;
  traceId: string;
  payload: unknown;
}

export interface Env {
  PAIRING_HUB: DurableObjectNamespace;
  RUNNER_GATEWAY: DurableObjectNamespace;
  RUN_ROOM: DurableObjectNamespace;
  MOCK_PLATFORM_SEED_HEX: string;
  MOCK_PLATFORM_PUBLIC_KEY_HEX: string;
  APP_NAME: string;
  PROTOCOL_VERSION: string;
  PLATFORM_API_TOKEN?: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
}
