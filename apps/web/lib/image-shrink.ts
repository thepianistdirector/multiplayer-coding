/**
 * Shrinks a project image in the browser before upload. Covers were uploaded at camera or export
 * size (up to 3 MB PNGs) and every Explore view downloaded them whole. Nothing here changes what
 * the server accepts: the result is still PNG, JPEG or WebP and goes through the same checks.
 */

/** Wider than any place the site shows an image (the project hero is at most ~1,200 CSS px). */
export const SHRINK_MAX_WIDTH = 1600;
/** Below this size an image is left alone: re-encoding it saves little and costs quality. */
export const SHRINK_MIN_BYTES = 400 * 1024;
const QUALITY = 0.85;

export type ShrinkPlan = { width: number; height: number; type: 'image/webp' | 'image/jpeg' } | null;

/**
 * Whether and how to re-encode. Returns null to keep the original. A PNG is only re-encoded to
 * WebP (which keeps transparency); when the browser cannot write WebP, a PNG stays as it is,
 * and a JPEG falls back to JPEG.
 */
export function shrinkPlan(
  image: { width: number; height: number; bytes: number; type: string },
  canWriteWebp: boolean,
): ShrinkPlan {
  if (image.width <= 0 || image.height <= 0) return null;
  if (image.bytes <= SHRINK_MIN_BYTES && image.width <= SHRINK_MAX_WIDTH) return null;
  const type = canWriteWebp ? 'image/webp' : image.type === 'image/jpeg' ? 'image/jpeg' : null;
  if (!type) return null;
  const scale = Math.min(1, SHRINK_MAX_WIDTH / image.width);
  return { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)), type };
}

/** Keeps the re-encoded file only when it is actually smaller. */
export function smallerFile(original: File, candidate: Blob | null, name: string): File {
  if (!candidate || candidate.size === 0 || candidate.size >= original.size) return original;
  const extension = candidate.type === 'image/webp' ? '.webp' : candidate.type === 'image/jpeg' ? '.jpg' : '';
  const base = name.replace(/\.[^.]+$/, '');
  return new File([candidate], extension ? `${base}${extension}` : name, { type: candidate.type });
}

function canvasBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, QUALITY));
}

let webpSupport: Promise<boolean> | null = null;
/** Safari before 17 ignores the requested type and writes PNG; detect it once. */
function browserWritesWebp(): Promise<boolean> {
  webpSupport ??= canvasBlob(Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), 'image/webp').then(
    (blob) => blob?.type === 'image/webp',
    () => false,
  );
  return webpSupport;
}

/**
 * Returns a smaller file for upload, or the original when shrinking would not help or fails.
 * `image` is the element the editor already decoded for its check, so no second full-size
 * bitmap is made. It never throws: any browser failure keeps the original file.
 */
export async function shrinkImageForUpload(file: File, type: string, name: string, image: HTMLImageElement): Promise<File> {
  try {
    const plan = shrinkPlan({ width: image.naturalWidth, height: image.naturalHeight, bytes: file.size, type }, await browserWritesWebp());
    if (!plan) return file;
    const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height });
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(image, 0, 0, plan.width, plan.height);
    const blob = await canvasBlob(canvas, plan.type);
    return smallerFile(file, blob && blob.type === plan.type ? blob : null, name);
  } catch {
    return file;
  }
}
