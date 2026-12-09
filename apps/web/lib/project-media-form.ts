/**
 * Types, limits and pure helpers for project images.
 *
 * Dependency-free at runtime so the image editor, the create form, the gallery
 * form and the server-side conversion share one vocabulary. Nothing here reads
 * the network or the DOM: file sniffing works on bytes the caller already
 * holds, and every validation returns messages the interface shows verbatim.
 *
 * The server stays authoritative for limits, ownership and image signatures;
 * the rules here reject ordinary mistakes before a byte is sent and keep the
 * words consistent when the server rejects something anyway.
 */

/** One image as the server describes it, staged (`projectId` null) or attached. */
export interface ProjectMedia {
  id: string;
  altText: string;
  caption: string;
  isReference: boolean;
  contentType: string;
  byteSize: number;
  /** Order inside the project gallery once attached; null while staged. */
  position: number | null;
  /** The owning project once attached; null while staged. */
  projectId: string | null;
  /** Milliseconds since the epoch. */
  createdAt: number;
  /** Milliseconds since the epoch while staged; null once attached. */
  expiresAt: number | null;
  /** The key the upload was sent with, on staged records; lets a lost answer be matched to its file. */
  uploadKey?: string;
}

/**
 * A file chosen for upload, without the file: enough to keep its identity
 * across a page change so a retry or a staged reload finds the same key.
 * Never carries bytes, a File, an object URL or a credential.
 */
export interface PendingUploadRecord {
  uploadKey: string;
  fileName: string;
  byteSize: number;
  /** True when the server may have stored the file although no answer was read. */
  uncertain: boolean;
  /** Bytes sent once the file was prepared (shrunk before upload); absent until a send starts. */
  uploadSize?: number;
  /** SHA-256 (hex) of the bytes sent under this key, so a retry after a page change sends the same bytes or none. */
  sentDigest?: string;
}

/** What a person decided about one image: which, in what words, and whether it is a concept reference. */
export interface ImageSelection {
  id: string;
  altText: string;
  caption: string;
  isReference: boolean;
}

export type ImageContentType = 'image/png' | 'image/jpeg' | 'image/webp';

export const IMAGE_CONTENT_TYPES: readonly ImageContentType[] = ['image/png', 'image/jpeg', 'image/webp'];
export const IMAGE_ACCEPT = IMAGE_CONTENT_TYPES.join(',');
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const IMAGES_MAX = 6;
export const IMAGES_AGGREGATE_BYTES = 8 * 1024 * 1024;
export const ALT_TEXT_MAX = 300;
export const CAPTION_MAX = 500;

export const MEDIA_API_BASE = '/api/v1/project-media';

/** Where the image bytes are served from. The server scopes access to the actor. */
export function mediaPreviewUrl(id: string): string {
  return `${MEDIA_API_BASE}/${encodeURIComponent(id)}`;
}

/** POST one multipart `image` with its `uploadKey` here. */
export function stagedUploadUrl(): string {
  return `${MEDIA_API_BASE}/staged`;
}

/** GET the signed-in actor's unexpired staged images: `{images: ProjectMedia[]}`. */
export function stagedListUrl(): string {
  return `${MEDIA_API_BASE}/staged`;
}

/** Multipart field carrying the per-file upload key. */
export const UPLOAD_KEY_FIELD = 'uploadKey';

/**
 * The key that makes one chosen file one stored image, however many times its
 * upload is retried. Made once when the file is chosen and never regenerated;
 * a retry sends the same key, so a lost response cannot store a second copy.
 */
export function newUploadKey(): string {
  return crypto.randomUUID();
}

export function projectImagesUrl(projectSlug: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectSlug)}/images`;
}

/** Stable element id for one image's control, so error summaries can link to it. */
export function mediaFieldId(id: string, part: 'item' | 'alt' | 'caption' | 'reference'): string {
  return `media-${part}-${id}`;
}

/* Type guards ------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isImageSelection(value: unknown): value is ImageSelection {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.altText === 'string' &&
    typeof value.caption === 'string' &&
    typeof value.isReference === 'boolean'
  );
}

export function isProjectMedia(value: unknown): value is ProjectMedia {
  if (!isRecord(value)) return false;
  const record = value;
  return (
    isImageSelection(value) &&
    typeof record.contentType === 'string' &&
    typeof record.byteSize === 'number' &&
    (record.position === null || typeof record.position === 'number') &&
    (record.projectId === null || typeof record.projectId === 'string') &&
    typeof record.createdAt === 'number' &&
    (record.expiresAt === null || typeof record.expiresAt === 'number') &&
    (record.uploadKey === undefined || typeof record.uploadKey === 'string')
  );
}

export function isProjectMediaList(value: unknown): value is ProjectMedia[] {
  return Array.isArray(value) && value.every(isProjectMedia);
}

export function isPendingUploadRecord(value: unknown): value is PendingUploadRecord {
  return (
    isRecord(value) &&
    typeof value.uploadKey === 'string' &&
    value.uploadKey.length > 0 &&
    typeof value.fileName === 'string' &&
    typeof value.byteSize === 'number' &&
    Number.isFinite(value.byteSize) &&
    value.byteSize >= 0 &&
    typeof value.uncertain === 'boolean' &&
    (value.uploadSize === undefined || (typeof value.uploadSize === 'number' && Number.isFinite(value.uploadSize) && value.uploadSize >= 0)) &&
    (value.sentDigest === undefined || (typeof value.sentDigest === 'string' && /^[0-9a-f]{64}$/.test(value.sentDigest)))
  );
}

export function isPendingUploadRecordList(value: unknown): value is PendingUploadRecord[] {
  return Array.isArray(value) && value.every(isPendingUploadRecord);
}

/** The staged image stored for this upload key, when the list carries one. */
export function stagedByUploadKey(images: readonly ProjectMedia[], uploadKey: string): ProjectMedia | null {
  if (!uploadKey) return null;
  return images.find((image) => image.uploadKey === uploadKey) ?? null;
}

/* Selections ---------------------------------------------------------------- */

/** The decision part of each image, in gallery order. */
export function selectionsOf(images: readonly ProjectMedia[]): ImageSelection[] {
  return images.map((image) => ({
    id: image.id,
    altText: image.altText,
    caption: image.caption,
    isReference: image.isReference,
  }));
}

export function selectionsEqual(a: readonly ImageSelection[], b: readonly ImageSelection[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((left, index) => {
    const right = b[index];
    return (
      right !== undefined &&
      left.id === right.id &&
      left.altText === right.altText &&
      left.caption === right.caption &&
      left.isReference === right.isReference
    );
  });
}

/** How one selection list differs from another, in terms a person can act on. */
export interface SelectionDifference {
  /** Ids only in `theirs`. */
  added: string[];
  /** Ids only in `mine`. */
  removed: string[];
  /** Ids in both whose alt text, caption or reference mark differ. */
  changed: string[];
  /** True when the ids common to both appear in a different order. */
  reordered: boolean;
  /** True when nothing differs at all. */
  same: boolean;
}

/**
 * Compares the person's entries (`mine`) with what the server holds (`theirs`),
 * so a conflict can be shown before either side is overwritten.
 */
export function compareSelections(mine: readonly ImageSelection[], theirs: readonly ImageSelection[]): SelectionDifference {
  const mineById = new Map(mine.map((item) => [item.id, item]));
  const theirsById = new Map(theirs.map((item) => [item.id, item]));
  const added = theirs.filter((item) => !mineById.has(item.id)).map((item) => item.id);
  const removed = mine.filter((item) => !theirsById.has(item.id)).map((item) => item.id);
  const changed = theirs
    .filter((item) => {
      const other = mineById.get(item.id);
      return (
        other !== undefined &&
        (other.altText !== item.altText || other.caption !== item.caption || other.isReference !== item.isReference)
      );
    })
    .map((item) => item.id);
  const commonMine = mine.filter((item) => theirsById.has(item.id)).map((item) => item.id);
  const commonTheirs = theirs.filter((item) => mineById.has(item.id)).map((item) => item.id);
  const reordered = commonMine.some((id, index) => commonTheirs[index] !== id);
  const same = added.length === 0 && removed.length === 0 && changed.length === 0 && !reordered;
  return { added, removed, changed, reordered, same };
}

export function serializeMediaIds(images: readonly { id: string }[]): string {
  return JSON.stringify(images.map((image) => image.id));
}

export function serializeImageSelections(images: readonly ImageSelection[]): string {
  return JSON.stringify(
    images.map((image) => ({
      id: image.id,
      altText: image.altText,
      caption: image.caption,
      isReference: image.isReference,
    })),
  );
}

/** A JSON array of non-empty strings, or null when the text is anything else. */
export function parseOrderedMediaIds(json: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string' && item.length > 0)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** A JSON array of image selections, or null when the text is anything else. */
export function parseImageSelections(json: string): ImageSelection[] | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed) || !parsed.every(isImageSelection)) return null;
    return parsed.map((item) => ({
      id: item.id,
      altText: item.altText,
      caption: item.caption,
      isReference: item.isReference,
    }));
  } catch {
    return null;
  }
}

/* Validation ---------------------------------------------------------------- */

export interface ImageSelectionError {
  /** Index in the submitted order. */
  index: number;
  id: string;
  part: 'alt' | 'caption';
  message: string;
}

export interface ImageSelectionValidation {
  /** Problems with the list as a whole: count, duplicates, order mismatch. */
  list: string[];
  /** Problems with one image's words. */
  items: ImageSelectionError[];
}

export function imageOrdinal(index: number): string {
  return index === 0 ? 'the cover image' : `image ${index + 1}`;
}

/**
 * Checks the words and the shape of a selection list. `orderedIds`, when given,
 * must list exactly the same ids in the same order, which is how the create form
 * submits the pair. Length rules count code points, matching the server.
 */
export function validateImageSelections(
  selections: readonly ImageSelection[],
  orderedIds?: readonly string[],
): ImageSelectionValidation {
  const list: string[] = [];
  const items: ImageSelectionError[] = [];
  if (selections.length > IMAGES_MAX) list.push(`Keep at most ${IMAGES_MAX} images.`);
  const seen = new Set<string>();
  for (const selection of selections) {
    if (seen.has(selection.id)) {
      list.push('An image is listed twice. Remove the duplicate.');
      break;
    }
    seen.add(selection.id);
  }
  if (orderedIds) {
    const same =
      orderedIds.length === selections.length && orderedIds.every((id, index) => selections[index]?.id === id);
    if (!same) list.push('The image order and the image details do not match. Reload the page and try again.');
  }
  selections.forEach((selection, index) => {
    const alt = selection.altText.trim();
    if (!alt) {
      items.push({ index, id: selection.id, part: 'alt', message: `Add alt text for ${imageOrdinal(index)}.` });
    } else if (Array.from(alt).length > ALT_TEXT_MAX) {
      items.push({
        index,
        id: selection.id,
        part: 'alt',
        message: `Keep the alt text for ${imageOrdinal(index)} to ${ALT_TEXT_MAX} characters.`,
      });
    }
    if (Array.from(selection.caption.trim()).length > CAPTION_MAX) {
      items.push({
        index,
        id: selection.id,
        part: 'caption',
        message: `Keep the caption for ${imageOrdinal(index)} to ${CAPTION_MAX} characters.`,
      });
    }
  });
  return { list, items };
}

/* Files ---------------------------------------------------------------------- */

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MiB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`;
  return `${bytes} B`;
}

export function contentTypeLabel(contentType: string): string {
  if (contentType === 'image/png') return 'PNG';
  if (contentType === 'image/jpeg') return 'JPEG';
  if (contentType === 'image/webp') return 'WebP';
  return contentType || 'Image';
}

/**
 * Whether one more file fits beside the images already chosen. The rules are
 * per-file size, count, and the aggregate size of everything selected; they are
 * checked here in the order a person can act on them.
 */
export function checkImageFile(
  file: { name: string; size: number },
  existing: readonly { byteSize: number }[],
): string | null {
  if (existing.length >= IMAGES_MAX) return `Only ${IMAGES_MAX} images can be selected. Remove one to add ${file.name}.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > IMAGE_MAX_BYTES) {
    return `${file.name} is ${formatBytes(file.size)}. Each image must be ${formatBytes(IMAGE_MAX_BYTES)} or smaller.`;
  }
  const total = existing.reduce((sum, item) => sum + item.byteSize, 0) + file.size;
  if (total > IMAGES_AGGREGATE_BYTES) {
    return `${file.name} would bring the images to ${formatBytes(total)} together. Keep the total under ${formatBytes(IMAGES_AGGREGATE_BYTES)}.`;
  }
  return null;
}

export interface SniffedImage {
  contentType: ImageContentType;
  animated: boolean;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let text = '';
  for (let index = offset; index < offset + length && index < bytes.length; index += 1) {
    text += String.fromCharCode(bytes[index] ?? 0);
  }
  return text;
}

function uint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) | ((bytes[offset + 1] ?? 0) << 16) | ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

/**
 * Recognises the three accepted formats from their bytes and tells an animated
 * PNG or WebP apart from a still one. Anything else, including GIF and SVG,
 * returns null. This is a signature check, not decoding; the browser decodes the
 * file afterwards and the server checks the signature again.
 */
export function sniffImage(bytes: Uint8Array): SniffedImage | null {
  if (bytes.length < 12) return null;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, index) => bytes[index] === byte)) {
    let offset = 8;
    let animated = false;
    while (offset + 8 <= bytes.length) {
      const length = uint32(bytes, offset);
      const type = ascii(bytes, offset + 4, 4);
      if (type === 'acTL') animated = true;
      if (type === 'IDAT' || type === 'IEND') break;
      offset += 12 + length;
    }
    return { contentType: 'image/png', animated };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { contentType: 'image/jpeg', animated: false };
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const chunk = ascii(bytes, 12, 4);
    const animated = chunk === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0;
    return { contentType: 'image/webp', animated };
  }
  return null;
}

/** The message for a file whose bytes are not a still PNG, JPEG or WebP. */
export function unsupportedImageMessage(fileName: string, bytes: Uint8Array): string {
  const head = ascii(bytes, 0, 5);
  if (head.startsWith('GIF8')) return `${fileName} is a GIF. Use a still PNG, JPEG or WebP.`;
  if (/^\s*</.test(ascii(bytes, 0, 64))) return `${fileName} looks like SVG or HTML. Use a still PNG, JPEG or WebP.`;
  return `${fileName} is not a PNG, JPEG or WebP image.`;
}

/* Lists ---------------------------------------------------------------------- */

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** A short spoken name for an image: its alt text when written, else its place in the list. */
export function mediaLabel(image: Pick<ProjectMedia, 'altText'>, index: number): string {
  const alt = image.altText.trim();
  const place = index === 0 ? 'Cover image' : `Image ${index + 1}`;
  return alt ? `${place}: ${alt}` : `${place} (no alt text yet)`;
}

/* Responses ------------------------------------------------------------------ */

/** The server's own words when it sent any, else the fallback. Never throws. */
export function errorMessageFrom(body: unknown, fallback: string): string {
  if (isRecord(body)) {
    const error = body.error;
    if (isRecord(error) && typeof error.message === 'string' && error.message.trim()) return error.message;
    if (typeof body.message === 'string' && body.message.trim()) return body.message;
  }
  return fallback;
}
