import { DomainError } from '@multiplayer/domain';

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

function invalid(message: string): never {
  throw new DomainError('INVALID_INPUT', message);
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
