import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { createId } from './ids.js';
import type { AppDatabase, Project } from './models.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export const PROJECT_MEDIA_LIMITS = {
  selectedImages: 6,
  bytesPerImage: 3 * 1024 * 1024,
  bytesPerProject: 8 * 1024 * 1024,
  stagedImagesPerActor: 12,
  stagedBytesPerActor: 16 * 1024 * 1024,
  totalBytesPerActor: 64 * 1024 * 1024,
  stagedTtlMs: 24 * 60 * 60 * 1000,
  altTextCodepoints: 300,
  captionCodepoints: 500,
  maxDimension: 32_768,
  maxPixels: 100_000_000,
} as const;

export type ProjectMediaContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ProjectMedia {
  id: string;
  projectId: string | null;
  contentType: ProjectMediaContentType;
  byteSize: number;
  altText: string;
  caption: string;
  isReference: boolean;
  position: number | null;
  createdAt: number;
  expiresAt: number | null;
}

export interface StagedProjectMedia extends ProjectMedia {
  uploadKey: string;
}

export interface ProjectMediaRecord extends ProjectMedia {
  ownerUserId: string;
  uploadKey: string;
  bytesBase64: string;
}

export interface ProjectMediaSelection {
  id: string;
  altText: string;
  caption: string;
  isReference: boolean;
}

export interface CreateStagedProjectMediaInput {
  uploadKey: string;
  bytes: Uint8Array;
  contentType: string;
  altText?: string;
  caption?: string;
  isReference?: boolean;
}

export interface UpdateProjectMediaInput {
  expected: ProjectMediaSelection[];
  images: ProjectMediaSelection[];
}

type MediaDatabase = AppDatabase & { projectMedia: ProjectMediaRecord[] };

function database(app: MultiplayerApp): MediaDatabase {
  const db = app.db as AppDatabase & { projectMedia?: ProjectMediaRecord[] };
  if (!Array.isArray(db.projectMedia)) {
    throw new Error('AppDatabase.projectMedia must be initialized before project-media use');
  }
  return db as MediaDatabase;
}

function invalid(message: string): never {
  throw new DomainError('INVALID_INPUT', message);
}

function notFound(): never {
  throw new DomainError('NOT_FOUND', 'Project media not found');
}

export function assertUploadKey(uploadKey: unknown): asserts uploadKey is string {
  if (
    typeof uploadKey !== 'string' ||
    uploadKey.length < 8 ||
    uploadKey.length > 200 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(uploadKey)
  ) {
    invalid('Upload key is invalid');
  }
}

function validatedText(value: unknown, field: string, limit: number, requireNonblank: boolean): string {
  if (typeof value !== 'string') invalid(`${field} must be text`);
  const points = [...value];
  if (points.length > limit || (requireNonblank && !value.trim())) {
    invalid(`${field} must contain ${requireNonblank ? '1' : '0'}–${limit} characters`);
  }
  if (
    points.some((point) => {
      const code = point.codePointAt(0)!;
      return code === 0 || (code >= 0xd800 && code <= 0xdfff);
    })
  ) {
    invalid(`${field} contains unsupported text`);
  }
  return value;
}

export function validateProjectMediaMetadata(input: Pick<CreateStagedProjectMediaInput, 'altText' | 'caption' | 'isReference'>) {
  const altText = validatedText(input.altText ?? '', 'Alternative text', PROJECT_MEDIA_LIMITS.altTextCodepoints, false);
  const caption = validatedText(input.caption ?? '', 'Caption', PROJECT_MEDIA_LIMITS.captionCodepoints, false);
  if (input.isReference !== undefined && typeof input.isReference !== 'boolean') invalid('Media reference label must be a boolean');
  return { altText, caption, isReference: input.isReference ?? false };
}

function uint16be(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! * 0x100 + bytes[offset + 1]!;
}

function uint16le(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! + bytes[offset + 1]! * 0x100;
}

function uint24le(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! + bytes[offset + 1]! * 0x100 + bytes[offset + 2]! * 0x10000;
}

function uint32be(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! * 0x1000000 + bytes[offset + 1]! * 0x10000 + bytes[offset + 2]! * 0x100 + bytes[offset + 3]!;
}

function uint32le(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! + bytes[offset + 1]! * 0x100 + bytes[offset + 2]! * 0x10000 + bytes[offset + 3]! * 0x1000000;
}

function assertDimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > PROJECT_MEDIA_LIMITS.maxDimension ||
    height > PROJECT_MEDIA_LIMITS.maxDimension ||
    width * height > PROJECT_MEDIA_LIMITS.maxPixels
  ) {
    invalid('Image dimensions are invalid or exceed the supported bounds');
  }
}

function assertPng(bytes: Uint8Array): void {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 45 || signature.some((value, index) => bytes[index] !== value)) {
    invalid('Image bytes do not match the declared PNG type');
  }
  let offset = 8;
  let chunks = 0;
  let sawHeader = false;
  let sawEnd = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) invalid('PNG container is truncated');
    const length = uint32be(bytes, offset);
    const end = offset + 12 + length;
    if (!Number.isSafeInteger(end) || end > bytes.length) invalid('PNG container is truncated');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (chunks === 0) {
      if (type !== 'IHDR' || length !== 13) invalid('PNG header is malformed');
      assertDimensions(uint32be(bytes, offset + 8), uint32be(bytes, offset + 12));
      sawHeader = true;
    }
    if (type === 'IEND') {
      if (length !== 0 || end !== bytes.length) invalid('PNG end marker is malformed');
      sawEnd = true;
    }
    if (sawEnd && end !== bytes.length) invalid('PNG contains data after its end marker');
    offset = end;
    chunks += 1;
  }
  if (!sawHeader || !sawEnd || offset !== bytes.length) invalid('PNG container is incomplete');
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function assertJpeg(bytes: Uint8Array): void {
  if (
    bytes.length < 12 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[bytes.length - 2] !== 0xff ||
    bytes[bytes.length - 1] !== 0xd9
  ) {
    invalid('Image bytes do not match the declared JPEG type');
  }
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  while (offset < bytes.length - 2) {
    if (bytes[offset] !== 0xff) invalid('JPEG marker stream is malformed');
    while (bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length - 1) invalid('JPEG container is truncated');
    const marker = bytes[offset++]!;
    if (marker === 0xd9) break;
    if (marker === 0xda) {
      if (offset + 2 > bytes.length - 2) invalid('JPEG scan header is truncated');
      const length = uint16be(bytes, offset);
      if (length < 2 || offset + length > bytes.length - 2) invalid('JPEG scan header is truncated');
      sawScan = true;
      break;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length - 2) invalid('JPEG segment is truncated');
    const length = uint16be(bytes, offset);
    if (length < 2 || offset + length > bytes.length - 2) invalid('JPEG segment is truncated');
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (length < 8) invalid('JPEG frame header is malformed');
      assertDimensions(uint16be(bytes, offset + 3), uint16be(bytes, offset + 5));
      sawFrame = true;
    }
    offset += length;
  }
  if (!sawFrame || !sawScan) invalid('JPEG container is missing a frame or scan header');
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function assertWebp(bytes: Uint8Array): void {
  if (
    bytes.length < 30 ||
    ascii(bytes, 0, 4) !== 'RIFF' ||
    ascii(bytes, 8, 4) !== 'WEBP' ||
    uint32le(bytes, 4) !== bytes.length - 8
  ) {
    invalid('Image bytes do not match the declared WebP type');
  }
  let offset = 12;
  let sawImage = false;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) invalid('WebP container is truncated');
    const type = ascii(bytes, offset, 4);
    const length = uint32le(bytes, offset + 4);
    const payload = offset + 8;
    const end = payload + length;
    const paddedEnd = end + (length % 2);
    if (!Number.isSafeInteger(paddedEnd) || paddedEnd > bytes.length) invalid('WebP chunk is truncated');
    if (type === 'VP8X') {
      if (length !== 10) invalid('WebP extended header is malformed');
      assertDimensions(uint24le(bytes, payload + 4) + 1, uint24le(bytes, payload + 7) + 1);
      sawImage = true;
    } else if (type === 'VP8 ') {
      if (
        length < 10 ||
        bytes[payload + 3] !== 0x9d ||
        bytes[payload + 4] !== 0x01 ||
        bytes[payload + 5] !== 0x2a
      ) {
        invalid('WebP lossy frame header is malformed');
      }
      assertDimensions(uint16le(bytes, payload + 6) & 0x3fff, uint16le(bytes, payload + 8) & 0x3fff);
      sawImage = true;
    } else if (type === 'VP8L') {
      if (length < 5 || bytes[payload] !== 0x2f) invalid('WebP lossless frame header is malformed');
      const bits = uint32le(bytes, payload + 1);
      assertDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
      sawImage = true;
    }
    offset = paddedEnd;
  }
  if (!sawImage || offset !== bytes.length) invalid('WebP container is incomplete');
}

export function validateProjectImageBytes(bytes: Uint8Array, declaredContentType: string): ProjectMediaContentType {
  if (!(bytes instanceof Uint8Array)) invalid('Image bytes are required');
  if (bytes.byteLength < 1 || bytes.byteLength > PROJECT_MEDIA_LIMITS.bytesPerImage) {
    invalid('Each image must contain 1 byte–3 MiB');
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(declaredContentType)) {
    invalid('Only JPEG, PNG, and WebP images are supported');
  }
  const contentType = declaredContentType as ProjectMediaContentType;
  if (contentType === 'image/png') assertPng(bytes);
  else if (contentType === 'image/jpeg') assertJpeg(bytes);
  else assertWebp(bytes);
  return contentType;
}

function selection(value: unknown, requireAlt = true): ProjectMediaSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Media selection must be an object');
  const row = value as Record<string, unknown>;
  const keys = ['id', 'altText', 'caption', 'isReference'];
  if (Object.keys(row).length !== keys.length || keys.some((key) => !(key in row))) {
    invalid('Media selection has invalid fields');
  }
  if (typeof row.id !== 'string' || !row.id) invalid('Media selection ID is invalid');
  if (typeof row.isReference !== 'boolean') invalid('Media reference label must be a boolean');
  return {
    id: row.id,
    altText: validatedText(row.altText, 'Alternative text', PROJECT_MEDIA_LIMITS.altTextCodepoints, requireAlt),
    caption: validatedText(row.caption, 'Caption', PROJECT_MEDIA_LIMITS.captionCodepoints, false),
    isReference: row.isReference,
  };
}

export function parseProjectMediaSelections(value: unknown, requireAlt = true): ProjectMediaSelection[] {
  if (!Array.isArray(value)) invalid('Media selections must be an array');
  if (value.length > PROJECT_MEDIA_LIMITS.stagedImagesPerActor) invalid('Too many media selections');
  const result = value.map((item) => selection(item, requireAlt));
  if (new Set(result.map((item) => item.id)).size !== result.length) invalid('Media selections contain duplicate IDs');
  return result;
}

function projectMedia(record: ProjectMediaRecord): ProjectMedia {
  const { ownerUserId: _ownerUserId, uploadKey: _uploadKey, bytesBase64: _bytesBase64, ...media } = record;
  return structuredClone(media);
}

function stagedProjectMedia(record: ProjectMediaRecord): StagedProjectMedia {
  return { ...projectMedia(record), uploadKey: record.uploadKey };
}

function storedSelection(record: ProjectMediaRecord): ProjectMediaSelection {
  return {
    id: record.id,
    altText: record.altText,
    caption: record.caption,
    isReference: record.isReference,
  };
}

function exactSelections(left: ProjectMediaSelection[], right: ProjectMediaSelection[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function requireConfigure(db: MediaDatabase, actorId: string, project: Project): void {
  const member = db.projectMembers.find((row) => row.projectId === project.id && row.userId === actorId);
  const orgMember = project.organizationId
    ? db.organizationMembers.find((row) => row.organizationId === project.organizationId && row.userId === actorId)
    : undefined;
  if (!['OWNER', 'ADMIN'].includes(member?.role ?? '') && !['ORG_OWNER', 'ORG_ADMIN'].includes(orgMember?.role ?? '')) {
    throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
  }
}

async function persistRows(app: MultiplayerApp, rows: ProjectMediaRecord[]): Promise<void> {
  const snapshot = structuredClone(app.db) as MediaDatabase;
  snapshot.projectMedia = structuredClone(rows);
  let committed = false;
  const commit = () => {
    if (committed) return;
    database(app).projectMedia = structuredClone(rows);
    committed = true;
  };
  await taskPublicationPersistence(app)(snapshot, commit);
  commit();
}

export async function createStagedProjectMedia(
  app: MultiplayerApp,
  actorId: string,
  input: CreateStagedProjectMediaInput,
): Promise<StagedProjectMedia> {
  assertUploadKey(input.uploadKey);
  const contentType = validateProjectImageBytes(input.bytes, input.contentType);
  const { altText, caption, isReference } = validateProjectMediaMetadata(input);
  const bytesBase64 = Buffer.from(input.bytes).toString('base64');
  return withTaskPublicationWrite(app, async () => {
    const db = database(app);
    if (!db.users.some((user) => user.id === actorId)) notFound();
    const at = Date.now();
    const existing = db.projectMedia.find((row) => row.ownerUserId === actorId && row.uploadKey === input.uploadKey);
    if (existing && !(existing.projectId === null && existing.expiresAt !== null && existing.expiresAt <= at)) {
      if (existing.projectId !== null || existing.expiresAt === null) notFound();
      if (existing.contentType !== contentType || existing.bytesBase64 !== bytesBase64) {
        throw new DomainError('CONFLICT', 'Upload key already identifies different image content');
      }
      return stagedProjectMedia(existing);
    }
    const retained = db.projectMedia.filter(
      (row) => !(row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt <= at),
    );
    const staged = retained.filter((row) => row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt > at);
    const stagedBytes = staged.reduce((sum, row) => sum + row.byteSize, 0);
    const totalBytes = retained
      .filter((row) => row.ownerUserId === actorId)
      .reduce((sum, row) => sum + row.byteSize, 0);
    if (staged.length >= PROJECT_MEDIA_LIMITS.stagedImagesPerActor || stagedBytes + input.bytes.byteLength > PROJECT_MEDIA_LIMITS.stagedBytesPerActor) {
      throw new DomainError('QUOTA_EXCEEDED', 'Staged media is full. Remove an existing upload or use a smaller image.');
    }
    if (totalBytes + input.bytes.byteLength > PROJECT_MEDIA_LIMITS.totalBytesPerActor) {
      throw new DomainError('QUOTA_EXCEEDED', 'Project media storage is full. Remove existing images or use a smaller image.');
    }
    const record: ProjectMediaRecord = {
      id: createId('pmed'),
      ownerUserId: actorId,
      uploadKey: input.uploadKey,
      projectId: null,
      contentType,
      bytesBase64,
      byteSize: input.bytes.byteLength,
      altText,
      caption,
      isReference,
      position: null,
      createdAt: at,
      expiresAt: at + PROJECT_MEDIA_LIMITS.stagedTtlMs,
    };
    const next = [...retained, record];
    await persistRows(app, next);
    return stagedProjectMedia(record);
  });
}

export function listStagedProjectMedia(app: MultiplayerApp, actorId: string): StagedProjectMedia[] {
  const at = Date.now();
  return database(app).projectMedia
    .filter((row) => row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt > at)
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
    .map(stagedProjectMedia);
}

export async function listProjectMedia(app: MultiplayerApp, slug: string, viewerId: string | null): Promise<ProjectMedia[]> {
  const project = await app.getProjectBySlug(slug, viewerId);
  return database(app).projectMedia
    .filter((row) => row.projectId === project.id)
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0) || left.id.localeCompare(right.id))
    .map(projectMedia);
}

export async function readProjectMedia(
  app: MultiplayerApp,
  id: string,
  viewerId: string | null,
): Promise<{ media: ProjectMedia; bytes: Uint8Array } | null> {
  const row = database(app).projectMedia.find((candidate) => candidate.id === id);
  if (!row) return null;
  if (row.projectId === null) {
    if (viewerId !== row.ownerUserId || row.expiresAt === null || row.expiresAt <= Date.now()) return null;
  } else {
    const project = database(app).projects.find((candidate) => candidate.id === row.projectId);
    if (!project) return null;
    try {
      await app.requireView(viewerId, project);
    } catch (error) {
      if ((error as { code?: string }).code === 'NOT_FOUND') return null;
      throw error;
    }
  }
  return { media: projectMedia(row), bytes: Uint8Array.from(Buffer.from(row.bytesBase64, 'base64')) };
}

export async function deleteStagedProjectMedia(app: MultiplayerApp, actorId: string, id: string): Promise<void> {
  return withTaskPublicationWrite(app, async () => {
    const db = database(app);
    const at = Date.now();
    const index = db.projectMedia.findIndex(
      (row) => row.id === id && row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt > at,
    );
    if (index < 0) notFound();
    const next = [...db.projectMedia.slice(0, index), ...db.projectMedia.slice(index + 1)];
    await persistRows(app, next);
  });
}

export async function updateStagedProjectMediaDetails(
  app: MultiplayerApp,
  actorId: string,
  selectionsInput: ProjectMediaSelection[],
): Promise<StagedProjectMedia[]> {
  const selections = parseProjectMediaSelections(selectionsInput, false);
  return withTaskPublicationWrite(app, async () => {
    const db = database(app);
    const at = Date.now();
    const selected = selections.map((item) => db.projectMedia.find(
      (row) => row.id === item.id && row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt > at,
    ));
    if (selected.some((row) => !row)) notFound();
    const updates = new Map(selections.map((item) => [item.id, item]));
    const next = db.projectMedia.map((row) => {
      const update = updates.get(row.id);
      return update ? { ...row, altText: update.altText, caption: update.caption, isReference: update.isReference } : row;
    });
    await persistRows(app, next);
    return selections.map((item) => stagedProjectMedia(next.find((row) => row.id === item.id)!));
  });
}

export function validateFileMediaSelection(app: MultiplayerApp, actorId: string, ids: string[]): void {
  if (!Array.isArray(ids) || ids.length > PROJECT_MEDIA_LIMITS.selectedImages || new Set(ids).size !== ids.length) {
    invalid('Project media selection is invalid');
  }
  const db = database(app);
  const at = Date.now();
  const rows = ids.map((id) => db.projectMedia.find(
    (row) => row.id === id && row.ownerUserId === actorId && row.projectId === null && row.expiresAt !== null && row.expiresAt > at,
  ));
  if (rows.some((row) => !row)) notFound();
  if (rows.reduce((sum, row) => sum + row!.byteSize, 0) > PROJECT_MEDIA_LIMITS.bytesPerProject) {
    invalid('Project media must total at most 8 MiB');
  }
  for (const row of rows) validatedText(row!.altText, 'Alternative text', PROJECT_MEDIA_LIMITS.altTextCodepoints, true);
}

export function attachFileProjectMedia(app: MultiplayerApp, actorId: string, project: Project, ids: string[]): void {
  validateFileMediaSelection(app, actorId, ids);
  const db = database(app);
  ids.forEach((id, position) => {
    const row = db.projectMedia.find((candidate) => candidate.id === id)!;
    row.projectId = project.id;
    row.position = position;
    row.expiresAt = null;
  });
}

export async function updateProjectMedia(
  app: MultiplayerApp,
  actorId: string,
  slug: string,
  input: UpdateProjectMediaInput,
): Promise<ProjectMedia[]> {
  const expected = parseProjectMediaSelections(input.expected, true);
  const images = parseProjectMediaSelections(input.images, true);
  if (images.length > PROJECT_MEDIA_LIMITS.selectedImages) invalid('A project can have at most 6 images');
  const visible = await app.getProjectBySlug(slug, actorId);
  await app.requireCap(actorId, visible, 'project.configure');
  return withTaskPublicationWrite(app, async () => {
    const db = database(app);
    const project = db.projects.find((row) => row.id === visible.id && row.slug === slug);
    if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
    requireConfigure(db, actorId, project);
    const current = db.projectMedia
      .filter((row) => row.projectId === project.id)
      .sort((left, right) => (left.position ?? 0) - (right.position ?? 0) || left.id.localeCompare(right.id));
    if (!exactSelections(current.map(storedSelection), expected)) {
      throw new DomainError('CONFLICT', 'Project media changed. Reload it before saving.');
    }
    const at = Date.now();
    const desired = images.map((item) => db.projectMedia.find((row) =>
      row.id === item.id && (row.projectId === project.id || (
        row.projectId === null && row.ownerUserId === actorId && row.expiresAt !== null && row.expiresAt > at
      )),
    ));
    if (desired.some((row) => !row)) notFound();
    if (desired.reduce((sum, row) => sum + row!.byteSize, 0) > PROJECT_MEDIA_LIMITS.bytesPerProject) {
      invalid('Project media must total at most 8 MiB');
    }
    const desiredIds = new Set(images.map((item) => item.id));
    const updates = new Map(images.map((item, position) => [item.id, { ...item, position }]));
    const next = db.projectMedia
      .filter((row) => row.projectId !== project.id || desiredIds.has(row.id))
      .map((row) => {
        const update = updates.get(row.id);
        if (!update) return row;
        return {
          ...row,
          projectId: project.id,
          position: update.position,
          altText: update.altText,
          caption: update.caption,
          isReference: update.isReference,
          expiresAt: null,
        };
      });
    await persistRows(app, next);
    return images.map((item) => projectMedia(next.find((row) => row.id === item.id)!));
  });
}
