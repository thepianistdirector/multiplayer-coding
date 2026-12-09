import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearProjectDraft, emptyProjectFormValues, readProjectDraft, writeProjectDraft } from '../lib/project-create-form';
import { SHRINK_MAX_WIDTH, SHRINK_MIN_BYTES, shrinkPlan, smallerFile } from '../lib/image-shrink';

const big = SHRINK_MIN_BYTES + 1;

describe('image shrink plan', () => {
  it('leaves small images that already fit alone', () => {
    expect(shrinkPlan({ width: 1200, height: 800, bytes: SHRINK_MIN_BYTES - 1, type: 'image/png' }, true)).toBeNull();
    expect(shrinkPlan({ width: SHRINK_MAX_WIDTH, height: 800, bytes: SHRINK_MIN_BYTES, type: 'image/png' }, true)).toBeNull();
    expect(shrinkPlan({ width: 0, height: 800, bytes: big, type: 'image/png' }, true)).toBeNull();
  });

  it('scales a wide image to the maximum width, keeping its ratio', () => {
    expect(shrinkPlan({ width: 3200, height: 1800, bytes: 100, type: 'image/jpeg' }, true)).toEqual({ width: SHRINK_MAX_WIDTH, height: 900, type: 'image/webp' });
  });

  it('re-encodes a heavy image that already fits, without upscaling', () => {
    expect(shrinkPlan({ width: 1400, height: 700, bytes: big, type: 'image/png' }, true)).toEqual({ width: 1400, height: 700, type: 'image/webp' });
  });

  it('never turns a PNG into JPEG (transparency) when the browser cannot write WebP', () => {
    expect(shrinkPlan({ width: 3000, height: 2000, bytes: big, type: 'image/png' }, false)).toBeNull();
    expect(shrinkPlan({ width: 3000, height: 2000, bytes: big, type: 'image/jpeg' }, false)).toMatchObject({ type: 'image/jpeg' });
  });
});

describe('smaller file', () => {
  const original = new File([new Uint8Array(1000)], 'cover.png', { type: 'image/png' });

  it('keeps the original unless the candidate is smaller', () => {
    expect(smallerFile(original, null, 'cover.png')).toBe(original);
    expect(smallerFile(original, new Blob([new Uint8Array(1000)], { type: 'image/webp' }), 'cover.png')).toBe(original);
    expect(smallerFile(original, new Blob([], { type: 'image/webp' }), 'cover.png')).toBe(original);
  });

  it('names the smaller file for its new type', () => {
    const file = smallerFile(original, new Blob([new Uint8Array(10)], { type: 'image/webp' }), 'cover.png');
    expect([file.name, file.type, file.size]).toEqual(['cover.webp', 'image/webp', 10]);
  });
});

describe('remembered pending rows keep what was sent', async () => {
  const { isPendingUploadRecord } = await import('../lib/project-media-form');
  const row = { uploadKey: 'k1', fileName: 'cover.png', byteSize: 3_000_000, uncertain: true };

  it('accepts the sent size and SHA-256 digest, and older rows without them', () => {
    expect(isPendingUploadRecord(row)).toBe(true);
    expect(isPendingUploadRecord({ ...row, uploadSize: 210_000, sentDigest: 'a'.repeat(64) })).toBe(true);
  });

  it('refuses a malformed size or digest', () => {
    expect(isPendingUploadRecord({ ...row, uploadSize: -1 })).toBe(false);
    expect(isPendingUploadRecord({ ...row, sentDigest: 'not-a-digest' })).toBe(false);
    expect(isPendingUploadRecord({ ...row, sentDigest: 'A'.repeat(64) })).toBe(false);
  });
});

describe('upload digest is saved before the request', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('reports the row with its digest before posting, and the form writes it at once', () => {
    const editor = read('../components/tanduna/ProjectImageEditor.tsx');
    const marked = editor.indexOf("patchPending(item.uploadKey, { status: 'uploading', uploadSize: file.size, sentDigest });");
    const reported = editor.indexOf('reportPending();', marked);
    const posted = editor.indexOf('await fetch(stagedUploadUrl()', marked);
    expect(marked).toBeGreaterThan(0);
    expect(reported).toBeGreaterThan(marked);
    expect(posted).toBeGreaterThan(reported);

    const form = read('../components/tanduna/ProjectCreateForm.tsx');
    const callback = form.slice(form.indexOf('const onPendingChange = useCallback('));
    const body = callback.slice(0, callback.indexOf('[draftKey]'));
    expect(body).toContain('if (!writeProjectDraft(window.sessionStorage, draftKey, draftRef.current)) clearProjectDraft(window.sessionStorage, draftKey);');
  });

  it('says whether the draft was written, so a full storage drops the stale draft', () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.includes('sentDigest')) throw new Error('QuotaExceededError');
        saved.set(key, value);
      },
      removeItem: (key: string) => void saved.delete(key),
    };
    const draft = { values: emptyProjectFormValues(), slugEdited: false, images: [], repositoryFullName: null, pendingUploads: [] };
    const row = { uploadKey: 'k1', fileName: 'a.png', byteSize: 10, uncertain: false };
    expect(writeProjectDraft(storage, 'd', { ...draft, pendingUploads: [row] })).toBe(true);
    expect(writeProjectDraft(storage, 'd', { ...draft, pendingUploads: [{ ...row, uncertain: true, sentDigest: 'a'.repeat(64) }] })).toBe(false);
    clearProjectDraft(storage, 'd');
    expect(readProjectDraft(storage, 'd')).toBeNull();
  });
});
