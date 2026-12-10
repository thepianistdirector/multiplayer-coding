'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ALT_TEXT_MAX,
  CAPTION_MAX,
  IMAGES_AGGREGATE_BYTES,
  IMAGES_MAX,
  IMAGE_ACCEPT,
  IMAGE_MAX_BYTES,
  UPLOAD_KEY_FIELD,
  checkImageFile,
  contentTypeLabel,
  errorMessageFrom,
  formatBytes,
  isProjectMedia,
  isProjectMediaList,
  mediaFieldId,
  mediaLabel,
  mediaPreviewUrl,
  moveItem,
  newUploadKey,
  sniffImage,
  stagedByUploadKey,
  stagedListUrl,
  stagedUploadUrl,
  unsupportedImageMessage,
  type PendingUploadRecord,
  type ProjectMedia,
} from '../../lib/project-media-form';
import { shrinkImageForUpload } from '../../lib/image-shrink';
import { Tag } from './Tag';

/** `lost`: the row came back from a page change without its file; only its key, name and size are known. */
type PendingStatus = 'queued' | 'checking' | 'uploading' | 'failed' | 'lost';

/**
 * A file chosen for upload that has no media id yet. `uploadKey` is made once
 * when the file is chosen and sent with every attempt for that file, so the
 * server stores one image however often it is retried. The File and preview
 * URL live only in this component; the owner is told the key, name, size and
 * whether the server may hold the file, never the bytes.
 */
interface PendingUpload {
  uploadKey: string;
  fileName: string;
  byteSize: number;
  file: File | null;
  previewUrl: string | null;
  status: PendingStatus;
  error: string | null;
  /** True when the server may have stored the image although no confirmation was read. */
  uncertain: boolean;
  /** Bytes actually sent once the file was prepared (shrunk); byteSize stays the chosen file's size for reattaching. */
  uploadSize?: number;
  /** SHA-256 of those bytes, remembered across a page change with the row. */
  sentDigest?: string;
}

/** What the last "Reload uploaded images" request found. */
type StagedList =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'loaded'; images: ProjectMedia[]; at: number }
  | { status: 'failed'; message: string };

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

const REFERENCE_HELP =
  'Marks a concept reference: a mockup, sketch or inspiration image rather than the project itself. It says nothing about how the image was made.';

async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Size for limits and display: what is sent once prepared, else the chosen file's size. */
function sentSize(item: PendingUpload): { byteSize: number } {
  return { byteSize: item.uploadSize ?? item.byteSize };
}

/** The decoded image, or null when the browser cannot decode it. */
function decodeInBrowser(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/**
 * Every listed row, as key, name and size, for the owner to remember across a
 * page change. A row is never dropped while it is being checked or read, so a
 * retry that stalls on the file cannot lose the key. A request in flight is
 * remembered as uncertain, because the page may leave before the answer.
 */
function recordsOf(pending: readonly PendingUpload[]): PendingUploadRecord[] {
  return pending.map((item) => ({
    uploadKey: item.uploadKey,
    fileName: item.fileName,
    byteSize: item.byteSize,
    uncertain: item.status === 'uploading' ? true : item.uncertain,
    ...(item.uploadSize === undefined ? {} : { uploadSize: item.uploadSize }),
    ...(item.sentDigest === undefined ? {} : { sentDigest: item.sentDigest }),
  }));
}

function recordsEqual(a: readonly PendingUploadRecord[], b: readonly PendingUploadRecord[]): boolean {
  return (
    a.length === b.length &&
    a.every((left, index) => {
      const right = b[index];
      return (
        right !== undefined &&
        left.uploadKey === right.uploadKey &&
        left.fileName === right.fileName &&
        left.byteSize === right.byteSize &&
        left.uncertain === right.uncertain &&
        left.uploadSize === right.uploadSize &&
        left.sentDigest === right.sentDigest
      );
    })
  );
}

/**
 * Chooses, checks, uploads, orders and describes project images.
 *
 * `value` is the list of images with a real media id, in gallery order; the
 * first is the cover. Alt text, caption and the concept-reference mark are
 * edited in place through `onChange`; nothing is sent per keystroke. Files
 * chosen here wait in a local queue and are checked (signature, stillness,
 * browser decode) and uploaded one at a time under a per-file upload key; an
 * image joins `value` only when the server answers with a media record. A
 * failed file stays listed with its reason and its key, and can be retried or
 * removed. When the answer was lost, the row says so and points to the
 * recovery below before any retry.
 *
 * "Reload uploaded images" lists what the server holds in the person's private
 * staging area. An image whose upload key matches a listed row is offered as
 * that row's stored result: using it replaces the row in one step, so one file
 * occupies one place and is counted once against the limits. Nothing from the
 * list is selected on its own.
 *
 * Rows given through `restoredPending` come back from a page change without
 * their file. They keep their key so the staging area can be searched for them
 * or the same file attached again under the same key; nothing is re-uploaded
 * under a new key by accident. `onPendingChange` reports every listed row, as
 * key, name, size and whether the server may hold it; a row in flight counts
 * as possibly held, and an existing doubt is never cleared by a later local
 * check or failed attempt, only by the row leaving the list.
 *
 * Removing a staged image deletes it on the server and keeps it listed if that
 * fails. Removing an attached image only takes it off the list; the gallery
 * changes when the owner saves. Nothing is deleted on mount or unmount; object
 * URLs made for previews are released when their file leaves the list.
 */
export function ProjectImageEditor({
  value,
  onChange,
  disabled = false,
  onBusyChange,
  showValidation = false,
  restoredPending,
  onPendingChange,
}: {
  value: ProjectMedia[];
  onChange: (images: ProjectMedia[]) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  /** Show alt text and caption problems for every image, not only touched ones. */
  showValidation?: boolean;
  /** Uploads remembered from before a page change; listed without their file, by key. */
  restoredPending?: PendingUploadRecord[];
  /** Called with every listed row's key, name, size and uncertainty whenever that set changes. */
  onPendingChange?: (records: PendingUploadRecord[]) => void;
}) {
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(() => new Set());
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [staged, setStaged] = useState<StagedList>({ status: 'idle' });
  const [announcement, setAnnouncement] = useState('');
  const valueRef = useRef(value);
  const pendingRef = useRef(pending);
  const processing = useRef(false);
  const active = useRef(true);
  const stagedVersion = useRef(0);
  const reported = useRef<PendingUploadRecord[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  // The exact file first sent for each upload key: a retry must send the same bytes, or the
  // server refuses the key as a conflict.
  const prepared = useRef(new Map<string, File>());
  const addRef = useRef<HTMLButtonElement>(null);
  const reloadRef = useRef<HTMLButtonElement>(null);
  const rejectedRef = useRef<HTMLDivElement>(null);
  const stagedRef = useRef<HTMLDivElement>(null);
  valueRef.current = value;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      for (const item of pendingRef.current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  useEffect(() => {
    if (rejected.length > 0) rejectedRef.current?.focus();
  }, [rejected]);

  useEffect(() => {
    if (staged.status === 'loaded' || staged.status === 'failed') stagedRef.current?.focus();
  }, [staged]);

  const busy =
    pending.some((item) => item.status === 'checking' || item.status === 'uploading') ||
    removing.size > 0 ||
    staged.status === 'loading';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const updatePending = useCallback((update: (current: PendingUpload[]) => PendingUpload[]) => {
    pendingRef.current = update(pendingRef.current);
    setPending(pendingRef.current);
  }, []);

  const patchPending = useCallback(
    (uploadKey: string, patch: Partial<PendingUpload>) =>
      updatePending((current) => current.map((item) => (item.uploadKey === uploadKey ? { ...item, ...patch } : item))),
    [updatePending],
  );

  // Rows remembered from before a page change join the list once, by key, without a file.
  useEffect(() => {
    if (!restoredPending || restoredPending.length === 0) return;
    updatePending((current) => {
      const known = new Set([...current.map((item) => item.uploadKey), ...valueRef.current.map((image) => image.uploadKey ?? '')]);
      const missing = restoredPending.filter((record) => !known.has(record.uploadKey));
      if (missing.length === 0) return current;
      return [
        ...current,
        ...missing.map<PendingUpload>((record) => ({
          uploadKey: record.uploadKey,
          fileName: record.fileName,
          byteSize: record.byteSize,
          ...(record.uploadSize === undefined ? {} : { uploadSize: record.uploadSize }),
          ...(record.sentDigest === undefined ? {} : { sentDigest: record.sentDigest }),
          file: null,
          previewUrl: null,
          status: 'lost',
          error: null,
          uncertain: record.uncertain,
        })),
      ];
    });
  }, [restoredPending, updatePending]);

  // Tell the owner about every listed row, only when that set changes.
  const reportPending = useCallback(() => {
    if (!onPendingChange) return;
    const records = recordsOf(pendingRef.current);
    if (recordsEqual(records, reported.current)) return;
    reported.current = records;
    onPendingChange(records);
  }, [onPendingChange]);
  useEffect(reportPending, [pending, reportPending]);

  /** Adds a confirmed image once; a retry whose earlier attempt did get stored is not listed twice. */
  const adopt = useCallback(
    (media: ProjectMedia, source: string) => {
      const existingIndex = valueRef.current.findIndex(
        (image) => image.id === media.id || (media.uploadKey !== undefined && image.uploadKey === media.uploadKey),
      );
      if (existingIndex >= 0) {
        const existing = valueRef.current[existingIndex];
        if (existing) setAnnouncement(`${source} was already listed as ${mediaLabel(existing, existingIndex)}.`);
        return;
      }
      const next = [...valueRef.current, media];
      valueRef.current = next;
      onChange(next);
      setAnnouncement(`${source} added as image ${next.length}. ${media.altText.trim() ? '' : 'Add its alt text.'}`.trim());
    },
    [onChange],
  );

  const uploadOne = useCallback(
    async (item: PendingUpload) => {
      if (!item.file || !item.previewUrl) {
        patchPending(item.uploadKey, { status: 'lost' });
        return;
      }
      // `uncertain` is left as it is: an earlier attempt may have been stored, and nothing that
      // happens locally, or fails on this attempt, proves otherwise. Only a confirmed answer or a
      // matched recovery removes the row, and with it the doubt.
      patchPending(item.uploadKey, { status: 'checking', error: null });
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await item.file.arrayBuffer());
      } catch {
        patchPending(item.uploadKey, {
          status: 'failed',
          error: `${item.fileName} could not be read from disk. If it was uploaded before, reload uploaded images to find it.`,
        });
        return;
      }
      const sniffed = sniffImage(bytes);
      if (!sniffed) {
        patchPending(item.uploadKey, { status: 'failed', error: unsupportedImageMessage(item.fileName, bytes) });
        return;
      }
      if (sniffed.animated) {
        patchPending(item.uploadKey, {
          status: 'failed',
          error: `${item.fileName} is animated. Use a still ${contentTypeLabel(sniffed.contentType)}.`,
        });
        return;
      }
      const decoded = await decodeInBrowser(item.previewUrl);
      if (!decoded) {
        patchPending(item.uploadKey, { status: 'failed', error: `${item.fileName} could not be decoded; the file may be damaged.` });
        return;
      }
      if (!active.current) return;
      let file = prepared.current.get(item.uploadKey);
      let sentDigest: string;
      try {
        if (!file) {
          const typed = item.file.type === sniffed.contentType ? item.file : new File([item.file], item.fileName, { type: sniffed.contentType });
          // A row that may have been sent before digests were remembered was sent as chosen; anything
          // else that is large or oversized is re-encoded smaller (WebP, at most 1600 px wide), and any
          // failure keeps the original.
          let candidate: File | null =
            item.uncertain && !item.sentDigest ? typed : await shrinkImageForUpload(typed, sniffed.contentType, item.fileName, decoded);
          // A row restored after a page change must send the bytes it sent before, or nothing:
          // the server refuses different bytes under the same key.
          if (item.sentDigest && (await sha256Hex(candidate)) !== item.sentDigest) {
            candidate = candidate !== typed && (await sha256Hex(typed)) === item.sentDigest ? typed : null;
          }
          if (!active.current) return;
          if (!candidate) {
            patchPending(item.uploadKey, {
              status: 'failed',
              uncertain: true,
              error: `${item.fileName} could not be prepared exactly as before. Reload uploaded images to find it; if it is not there, remove this row and add the file again.`,
            });
            return;
          }
          file = candidate;
          prepared.current.set(item.uploadKey, file);
        }
        sentDigest = item.sentDigest ?? (await sha256Hex(file));
      } catch {
        if (!active.current) return;
        patchPending(item.uploadKey, {
          status: 'failed',
          error: `${item.fileName} could not be prepared for upload. Try again.`,
        });
        return;
      }
      if (!active.current) return;
      patchPending(item.uploadKey, { status: 'uploading', uploadSize: file.size, sentDigest });
      // The row's digest and doubt are saved before the request leaves, so a page change at any
      // point after this restores a row that can only resend these exact bytes.
      reportPending();
      const form = new FormData();
      form.append(UPLOAD_KEY_FIELD, item.uploadKey);
      form.append('image', file, file.name);
      let response: Response;
      let body: unknown;
      try {
        response = await fetch(stagedUploadUrl(), {
          method: 'POST',
          credentials: 'same-origin',
          body: form,
          headers: { Accept: 'application/json' },
        });
        body = await response.json().catch(() => null);
      } catch {
        if (!active.current) return;
        patchPending(item.uploadKey, {
          status: 'failed',
          uncertain: true,
          error: `The connection failed before the server answered for ${item.fileName}. It may have been stored anyway.`,
        });
        return;
      }
      if (!active.current) return;
      if (!response.ok) {
        patchPending(item.uploadKey, {
          status: 'failed',
          uncertain: item.uncertain || response.status >= 500,
          error: errorMessageFrom(body, `${item.fileName} was not accepted by the server.`),
        });
        return;
      }
      const media = (body as { media?: unknown } | null)?.media;
      if (!isProjectMedia(media) || !media.id) {
        patchPending(item.uploadKey, {
          status: 'failed',
          uncertain: true,
          error: `The server did not confirm the upload of ${item.fileName}.`,
        });
        return;
      }
      URL.revokeObjectURL(item.previewUrl);
      prepared.current.delete(item.uploadKey);
      updatePending((current) => current.filter((entry) => entry.uploadKey !== item.uploadKey));
      adopt(media, item.fileName);
    },
    [adopt, patchPending, reportPending, updatePending],
  );

  const runQueue = useCallback(async () => {
    if (processing.current) return;
    processing.current = true;
    try {
      for (;;) {
        const next = pendingRef.current.find((item) => item.status === 'queued');
        if (!next || !active.current) break;
        await uploadOne(next);
      }
    } finally {
      processing.current = false;
    }
  }, [uploadOne]);

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    const problems: string[] = [];
    const accepted: PendingUpload[] = [];
    const existing: { byteSize: number }[] = [...valueRef.current, ...pendingRef.current.map(sentSize)];
    for (const file of files) {
      const problem = checkImageFile(file, existing);
      if (problem) {
        problems.push(problem);
        continue;
      }
      const item: PendingUpload = {
        uploadKey: newUploadKey(),
        fileName: file.name || 'image',
        byteSize: file.size,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'queued',
        error: null,
        uncertain: false,
      };
      accepted.push(item);
      existing.push(item);
    }
    setRejected(problems);
    if (accepted.length > 0) {
      updatePending((current) => [...current, ...accepted]);
      setAnnouncement(accepted.length === 1 ? 'Checking one image.' : `Checking ${accepted.length} images in turn.`);
      void runQueue();
    }
  };

  /** The same file chosen again for a row that lost it: same key, so the server sees the earlier upload, not a new one. */
  const reattach = (uploadKey: string, file: File) => {
    const item = pendingRef.current.find((entry) => entry.uploadKey === uploadKey);
    if (!item) return;
    if (file.size !== item.byteSize) {
      setRejected([
        `${file.name} is ${formatBytes(file.size)}, but ${item.fileName} was ${formatBytes(item.byteSize)}. Choose the same file, or remove the row and add the new file separately.`,
      ]);
      return;
    }
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    patchPending(uploadKey, {
      file,
      fileName: file.name || item.fileName,
      previewUrl: URL.createObjectURL(file),
      status: 'queued',
      error: null,
    });
    setRejected([]);
    setAnnouncement(`${file.name} attached again under its earlier upload key. Checking it.`);
    void runQueue();
  };

  const focusAdd = () => requestAnimationFrame(() => addRef.current?.focus());

  /** Same file, same key: the server treats this as the earlier attempt, not a second image. */
  const retry = (uploadKey: string) => {
    patchPending(uploadKey, { status: 'queued', error: null });
    void runQueue();
  };

  const dropPending = (uploadKey: string) => {
    const item = pendingRef.current.find((entry) => entry.uploadKey === uploadKey);
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    prepared.current.delete(uploadKey);
    updatePending((current) => current.filter((entry) => entry.uploadKey !== uploadKey));
    focusAdd();
  };

  const reloadStaged = async () => {
    const mine = ++stagedVersion.current;
    setStaged({ status: 'loading' });
    try {
      const response = await fetch(stagedListUrl(), {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const body: unknown = await response.json().catch(() => null);
      if (!active.current || mine !== stagedVersion.current) return;
      const images = (body as { images?: unknown } | null)?.images;
      if (!response.ok || !isProjectMediaList(images)) {
        setStaged({
          status: 'failed',
          message: errorMessageFrom(body, 'The uploaded images could not be listed. Your entries are kept; try again.'),
        });
        return;
      }
      setStaged({ status: 'loaded', images, at: Date.now() });
    } catch {
      if (!active.current || mine !== stagedVersion.current) return;
      setStaged({ status: 'failed', message: 'The connection failed before the server listed the uploaded images. Try again.' });
    }
  };

  /** The listed row this stored image is the result of, by upload key. */
  const pendingFor = (image: ProjectMedia): PendingUpload | null =>
    image.uploadKey === undefined ? null : pendingRef.current.find((item) => item.uploadKey === image.uploadKey) ?? null;

  /** Everything that will occupy a place once `image` is added: the matching row, if any, gives its place to the image. */
  const othersFor = (image: ProjectMedia): { byteSize: number }[] => [
    ...valueRef.current,
    ...pendingRef.current.filter((item) => item.uploadKey !== image.uploadKey).map(sentSize),
  ];

  const addStaged = (image: ProjectMedia) => {
    if (valueRef.current.some((entry) => entry.id === image.id || (image.uploadKey !== undefined && entry.uploadKey === image.uploadKey))) {
      return;
    }
    const match = pendingFor(image);
    const problem = checkImageFile(
      { name: match ? match.fileName : image.altText.trim() || `the ${contentTypeLabel(image.contentType)} of ${formatBytes(image.byteSize)}`, size: image.byteSize },
      othersFor(image),
    );
    if (problem) {
      setRejected([problem]);
      return;
    }
    if (match) {
      // One step: the row leaves, its preview is released, and the stored image takes its place.
      if (match.previewUrl) URL.revokeObjectURL(match.previewUrl);
      prepared.current.delete(match.uploadKey);
      updatePending((current) => current.filter((entry) => entry.uploadKey !== match.uploadKey));
      adopt(image, match.fileName);
    } else {
      adopt(image, image.altText.trim() ? `“${image.altText.trim()}”` : 'The uploaded image');
    }
    requestAnimationFrame(() => document.getElementById(mediaFieldId(image.id, 'alt'))?.focus());
  };

  const update = (id: string, patch: Partial<Pick<ProjectMedia, 'altText' | 'caption' | 'isReference'>>) =>
    onChange(valueRef.current.map((image) => (image.id === id ? { ...image, ...patch } : image)));

  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= value.length) return;
    const moved = value[index];
    if (!moved) return;
    onChange(moveItem(value, index, target));
    setAnnouncement(`${mediaLabel(moved, index)} moved to position ${target + 1}${target === 0 ? ', now the cover' : ''}.`);
    const edge = (offset < 0 && target === 0) || (offset > 0 && target === value.length - 1);
    const part = edge ? (offset < 0 ? 'down' : 'up') : offset < 0 ? 'up' : 'down';
    requestAnimationFrame(() => document.getElementById(`media-move-${part}-${moved.id}`)?.focus());
  };

  const remove = async (image: ProjectMedia, index: number) => {
    if (image.projectId !== null) {
      onChange(valueRef.current.filter((entry) => entry.id !== image.id));
      setAnnouncement(`${mediaLabel(image, index)} removed from the list. It leaves the gallery when you save.`);
      focusAdd();
      return;
    }
    setRemoving((current) => new Set(current).add(image.id));
    setRemoveErrors((current) => {
      const next = { ...current };
      delete next[image.id];
      return next;
    });
    try {
      const response = await fetch(mediaPreviewUrl(image.id), {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok && response.status !== 404) {
        const body: unknown = await response.json().catch(() => null);
        throw new Error(errorMessageFrom(body, 'The image could not be removed. It is still listed.'));
      }
      if (!active.current) return;
      onChange(valueRef.current.filter((entry) => entry.id !== image.id));
      setStaged((current) =>
        current.status === 'loaded' ? { ...current, images: current.images.filter((entry) => entry.id !== image.id) } : current,
      );
      setAnnouncement(`${mediaLabel(image, index)} removed.`);
      focusAdd();
    } catch (cause) {
      if (!active.current) return;
      setRemoveErrors((current) => ({
        ...current,
        [image.id]: cause instanceof Error ? cause.message : 'The image could not be removed. It is still listed.',
      }));
    } finally {
      if (active.current) {
        setRemoving((current) => {
          const next = new Set(current);
          next.delete(image.id);
          return next;
        });
      }
    }
  };

  const touch = (id: string) => setTouched((current) => (current.has(id) ? current : new Set(current).add(id)));

  const totalBytes = useMemo(
    () => value.reduce((sum, image) => sum + image.byteSize, 0) + pending.reduce((sum, item) => sum + sentSize(item).byteSize, 0),
    [value, pending],
  );
  const count = value.length + pending.length;
  const full = count >= IMAGES_MAX;
  const unconfirmedCount = pending.filter((item) => item.status === 'lost' || (item.status === 'failed' && item.uncertain)).length;
  const stagedImages = staged.status === 'loaded' ? staged.images : null;

  // Only staged images not already listed are offered; an attached image is never in the staging area.
  const recoverable = useMemo(() => {
    if (!stagedImages) return [];
    const ids = new Set(value.map((image) => image.id));
    const keys = new Set(value.map((image) => image.uploadKey).filter((key): key is string => typeof key === 'string'));
    return stagedImages.filter((image) => !ids.has(image.id) && !(image.uploadKey !== undefined && keys.has(image.uploadKey)));
  }, [stagedImages, value]);
  const alreadyListed = stagedImages ? stagedImages.length - recoverable.length : 0;
  const matchedCount = stagedImages ? pending.filter((item) => stagedByUploadKey(stagedImages, item.uploadKey) !== null).length : 0;

  return (
    <div className="grid gap-4" aria-busy={busy || undefined}>
      {rejected.length > 0 ? (
        <div ref={rejectedRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {rejected.length === 1 ? 'One file was not added.' : `${rejected.length} files were not added.`}
          </p>
          <ul className="m-0 grid gap-1 pl-4">
            {rejected.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {count === 0 ? (
        <div className="td-empty" data-align="start">
          <p className="td-empty-title">No images yet</p>
          <p>Add screenshots, artwork or concept references. The first image becomes the cover.</p>
        </div>
      ) : (
        <ol className="m-0 grid list-none gap-3 p-0" aria-label="Selected images">
          {value.map((image, index) => (
            <ImageItem
              key={image.id}
              image={image}
              index={index}
              count={value.length}
              disabled={disabled}
              removing={removing.has(image.id)}
              removeError={removeErrors[image.id]}
              showErrors={showValidation || touched.has(image.id)}
              onTouch={() => touch(image.id)}
              onUpdate={(patch) => update(image.id, patch)}
              onMove={(offset) => move(index, offset)}
              onRemove={() => void remove(image, index)}
            />
          ))}
          {pending.map((item, offset) => (
            <PendingItem
              key={item.uploadKey}
              item={item}
              index={value.length + offset}
              disabled={disabled}
              stored={stagedImages ? stagedByUploadKey(stagedImages, item.uploadKey) !== null : false}
              onRetry={() => retry(item.uploadKey)}
              onReattach={(file) => reattach(item.uploadKey, file)}
              onRemove={() => dropPending(item.uploadKey)}
              onReloadStaged={() => reloadRef.current?.focus()}
              onUseStored={() => {
                const stored = stagedImages ? stagedByUploadKey(stagedImages, item.uploadKey) : null;
                if (stored) addStaged(stored);
              }}
            />
          ))}
        </ol>
      )}

      <div className="grid gap-2">
        <div className="td-form-actions">
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFiles}
            disabled={disabled || full}
          />
          <button ref={addRef} type="button" className="td-btn" disabled={disabled || full} onClick={() => inputRef.current?.click()}>
            {count === 0 ? 'Add images' : 'Add more images'}
          </button>
          <button
            ref={reloadRef}
            type="button"
            className={unconfirmedCount > 0 ? 'td-btn' : 'td-btn td-btn-ghost'}
            disabled={disabled || staged.status === 'loading'}
            aria-describedby="media-reload-hint"
            onClick={() => void reloadStaged()}
          >
            {staged.status === 'loading' ? 'Loading uploaded images…' : 'Reload uploaded images'}
          </button>
          <span className="text-[12.5px] text-[var(--text-muted)]">
            {count} of {IMAGES_MAX} · {formatBytes(totalBytes)} of {formatBytes(IMAGES_AGGREGATE_BYTES)}
          </span>
        </div>
        <p className="td-hint !mt-0">
          PNG, JPEG or WebP, up to {formatBytes(IMAGE_MAX_BYTES)} each. Alt text is required for every image before
          saving.
        </p>
        <p id="media-reload-hint" className="td-hint !mt-0">
          {unconfirmedCount > 0
            ? `${unconfirmedCount === 1 ? 'One upload was' : `${unconfirmedCount} uploads were`} not confirmed. Reload uploaded images to see whether the server stored ${unconfirmedCount === 1 ? 'it' : 'them'} before retrying; a stored one is matched to its row by upload key.`
            : 'Finds uploads that are not attached yet, for example after a reload.'}
        </p>
      </div>

      {staged.status === 'failed' ? (
        <div ref={stagedRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">Uploaded images could not be listed.</p>
          <p>{staged.message}</p>
        </div>
      ) : null}
      {staged.status === 'loaded' ? (
        <div
          ref={stagedRef}
          tabIndex={-1}
          role="region"
          aria-labelledby="media-staged-title"
          className="td-box grid gap-3 outline-none"
        >
          <div className="grid gap-1">
            <p id="media-staged-title" className="td-box-title">
              Uploaded, not yet in this list
              <span className="font-normal text-[var(--text-muted)]">
                {' '}
                · checked at <span suppressHydrationWarning>{TIME.format(new Date(staged.at))}</span>
              </span>
            </p>
            <p className="td-hint !mt-0" role="status">
              {recoverable.length === 0
                ? alreadyListed > 0
                  ? `Every uploaded image on the server is already listed above${alreadyListed === 1 ? '' : ` (${alreadyListed})`}. Nothing to recover.`
                  : unconfirmedCount > 0
                    ? 'The server holds no uploaded image for you right now, so the unconfirmed uploads were not stored. Retry them, or attach the file again: the same upload key is sent, so nothing is stored twice.'
                    : 'The server holds no uploaded image for you right now.'
                : matchedCount > 0
                  ? `${matchedCount === 1 ? 'One image matches an unconfirmed upload' : `${matchedCount} images match unconfirmed uploads`} above by upload key. Using it takes that row's place. Add only the other images that belong here.`
                  : 'These are yours and private until a project uses them. Add only the ones that belong here.'}
            </p>
          </div>
          {recoverable.length > 0 ? (
            <ul className="m-0 grid list-none gap-2 p-0" aria-label="Uploaded images not in this list">
              {recoverable.map((image) => {
                const match = pendingFor(image);
                const problem = checkImageFile({ name: match ? match.fileName : 'this image', size: image.byteSize }, othersFor(image));
                const name = image.altText.trim() || `${contentTypeLabel(image.contentType)}, ${formatBytes(image.byteSize)}`;
                return (
                  <li key={image.id} className="flex min-w-0 flex-wrap items-center gap-3">
                    <a
                      href={mediaPreviewUrl(image.id)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open the uploaded image ${name} at full size in a new tab`}
                      className="block flex-none rounded-md"
                    >
                      <Preview src={mediaPreviewUrl(image.id)} small />
                    </a>
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] leading-[1.45] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                        {image.altText.trim() ? image.altText : <span className="text-[var(--text-muted)]">No alt text yet</span>}
                        {match ? <Tag tone="accent">Matches {match.fileName}</Tag> : null}
                      </p>
                      {image.caption.trim() ? (
                        <p className="m-0 text-[12.5px] leading-[1.45] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                          {image.caption}
                        </p>
                      ) : null}
                      <p className="td-row-facts">
                        <span>{contentTypeLabel(image.contentType)}</span>
                        <span>{formatBytes(image.byteSize)}</span>
                        <span>
                          Uploaded <span suppressHydrationWarning>{TIME.format(new Date(image.createdAt))}</span>
                        </span>
                        {image.expiresAt !== null ? (
                          <span>
                            Kept until <span suppressHydrationWarning>{TIME.format(new Date(image.expiresAt))}</span>
                          </span>
                        ) : null}
                        {image.isReference ? <span>Concept reference</span> : null}
                      </p>
                      {problem ? <p className="td-hint !mt-0">{problem}</p> : null}
                    </div>
                    <button
                      type="button"
                      className="td-btn td-btn-sm"
                      disabled={disabled || Boolean(problem)}
                      aria-label={
                        match ? `Use the uploaded image ${name} for ${match.fileName}` : `Add the uploaded image ${name} to this list`
                      }
                      onClick={() => addStaged(image)}
                    >
                      {match ? `Use for ${match.fileName}` : 'Add to list'}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

/* Items ----------------------------------------------------------------------- */

function Preview({ src, className, small = false }: { src: string | null; className?: string; small?: boolean }) {
  const size = small ? 56 : 88;
  return (
    <div
      className={`flex flex-none items-center justify-center overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] ${className ?? ''}`}
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <span aria-hidden="true" className="px-1 text-center text-[11px] leading-[1.3] text-[var(--text-muted)]">
          No preview
        </span>
      )}
    </div>
  );
}

function ImageItem({
  image,
  index,
  count,
  disabled,
  removing,
  removeError,
  showErrors,
  onTouch,
  onUpdate,
  onMove,
  onRemove,
}: {
  image: ProjectMedia;
  index: number;
  count: number;
  disabled: boolean;
  removing: boolean;
  removeError: string | undefined;
  showErrors: boolean;
  onTouch: () => void;
  onUpdate: (patch: Partial<Pick<ProjectMedia, 'altText' | 'caption' | 'isReference'>>) => void;
  onMove: (offset: number) => void;
  onRemove: () => void;
}) {
  const label = mediaLabel(image, index);
  const titleId = `${mediaFieldId(image.id, 'item')}-title`;
  const altId = mediaFieldId(image.id, 'alt');
  const captionId = mediaFieldId(image.id, 'caption');
  const referenceId = mediaFieldId(image.id, 'reference');
  const altLength = Array.from(image.altText.trim()).length;
  const captionLength = Array.from(image.caption.trim()).length;
  const altError = showErrors
    ? altLength === 0
      ? 'Add alt text: what a person who cannot see the image should know.'
      : altLength > ALT_TEXT_MAX
        ? `Keep the alt text to ${ALT_TEXT_MAX} characters.`
        : undefined
    : undefined;
  const captionError = showErrors && captionLength > CAPTION_MAX ? `Keep the caption to ${CAPTION_MAX} characters.` : undefined;
  const staged = image.projectId === null;
  const controlsDisabled = disabled || removing;

  return (
    <li id={mediaFieldId(image.id, 'item')} className="td-box grid gap-3" aria-labelledby={titleId} tabIndex={-1}>
      <div className="flex min-w-0 gap-3">
        <a
          href={mediaPreviewUrl(image.id)}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${label} at full size in a new tab`}
          className="block flex-none rounded-md"
        >
          <Preview src={mediaPreviewUrl(image.id)} />
        </a>
        <div className="grid min-w-0 flex-1 content-start gap-1">
          <p id={titleId} className="td-box-title flex flex-wrap items-center gap-2">
            <span>Image {index + 1}</span>
            {index === 0 ? <Tag tone="accent">Cover</Tag> : null}
            {image.isReference ? <Tag tone="muted">Concept reference</Tag> : null}
          </p>
          <p className="td-row-facts">
            <span>{contentTypeLabel(image.contentType)}</span>
            <span>{formatBytes(image.byteSize)}</span>
            <span>
              {staged ? (
                image.expiresAt !== null ? (
                  <>
                    Staged until <span suppressHydrationWarning>{TIME.format(new Date(image.expiresAt))}</span>
                  </>
                ) : (
                  'Staged'
                )
              ) : (
                'Attached'
              )}
            </span>
          </p>
        </div>
      </div>

      <div className="td-field">
        <label htmlFor={altId} className="td-label">
          Alt text<span className="sr-only"> (required)</span>
        </label>
        <textarea
          id={altId}
          className="td-input"
          rows={2}
          value={image.altText}
          aria-required
          aria-invalid={altError ? true : undefined}
          aria-describedby={altError ? `${altId}-error` : `${altId}-hint`}
          disabled={controlsDisabled}
          onChange={(event) => onUpdate({ altText: event.target.value })}
          onBlur={onTouch}
        />
        {altError ? (
          <p id={`${altId}-error`} className="td-error">
            {altError}
          </p>
        ) : (
          <p id={`${altId}-hint`} className="td-hint">
            What the image shows, in one or two sentences. Up to {ALT_TEXT_MAX} characters
            {altLength > ALT_TEXT_MAX * 0.8 ? `; ${ALT_TEXT_MAX - altLength} left` : ''}.
          </p>
        )}
      </div>
      <div className="td-field">
        <label htmlFor={captionId} className="td-label">
          Caption
        </label>
        <textarea
          id={captionId}
          className="td-input"
          rows={2}
          value={image.caption}
          aria-invalid={captionError ? true : undefined}
          aria-describedby={captionError ? `${captionId}-error` : `${captionId}-hint`}
          disabled={controlsDisabled}
          onChange={(event) => onUpdate({ caption: event.target.value })}
          onBlur={onTouch}
        />
        {captionError ? (
          <p id={`${captionId}-error`} className="td-error">
            {captionError}
          </p>
        ) : (
          <p id={`${captionId}-hint`} className="td-hint">
            Optional, shown under the image. Up to {CAPTION_MAX} characters
            {captionLength > CAPTION_MAX * 0.8 ? `; ${CAPTION_MAX - captionLength} left` : ''}.
          </p>
        )}
      </div>
      <label htmlFor={referenceId} className="td-choice">
        <input
          id={referenceId}
          type="checkbox"
          checked={image.isReference}
          disabled={controlsDisabled}
          aria-describedby={`${referenceId}-help`}
          onChange={(event) => onUpdate({ isReference: event.target.checked })}
        />
        <span className="min-w-0">
          <span className="td-choice-title">Concept reference</span>
          <span id={`${referenceId}-help`} className="td-choice-body">
            {REFERENCE_HELP}
          </span>
        </span>
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          id={`media-move-up-${image.id}`}
          type="button"
          className="td-btn td-btn-sm"
          disabled={controlsDisabled || index === 0}
          aria-label={`Move up ${label}`}
          onClick={() => onMove(-1)}
        >
          Move up
        </button>
        <button
          id={`media-move-down-${image.id}`}
          type="button"
          className="td-btn td-btn-sm"
          disabled={controlsDisabled || index === count - 1}
          aria-label={`Move down ${label}`}
          onClick={() => onMove(1)}
        >
          Move down
        </button>
        <button
          type="button"
          className="td-btn td-btn-sm td-btn-danger"
          disabled={controlsDisabled}
          aria-label={`Remove ${label}`}
          onClick={onRemove}
        >
          {removing ? 'Removing…' : 'Remove'}
        </button>
      </div>
      {removeError ? (
        <p className="td-error !mt-0" role="alert">
          {removeError}
        </p>
      ) : null}
    </li>
  );
}

const PENDING_LABEL: Record<PendingStatus, string> = {
  queued: 'Waiting to upload',
  checking: 'Checking the file…',
  uploading: 'Uploading…',
  failed: 'Upload failed',
  lost: 'File not available on this page',
};

function PendingItem({
  item,
  index,
  disabled,
  stored,
  onRetry,
  onReattach,
  onRemove,
  onReloadStaged,
  onUseStored,
}: {
  item: PendingUpload;
  index: number;
  disabled: boolean;
  /** True when the last staged reload found an image stored under this row's key. */
  stored: boolean;
  onRetry: () => void;
  onReattach: (file: File) => void;
  onRemove: () => void;
  /** Takes the person to the "Reload uploaded images" control below the list. */
  onReloadStaged: () => void;
  /** Replaces this row with the image stored under its key. */
  onUseStored: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const titleId = `pending-${item.uploadKey}-title`;
  const inFlight = item.status === 'checking' || item.status === 'uploading';
  const lost = item.status === 'lost';
  const unconfirmed = lost ? item.uncertain : item.status === 'failed' && item.uncertain;
  const canRetry = item.status === 'failed' && !stored;
  const status = stored
    ? 'Stored on the server'
    : lost
      ? item.uncertain
        ? 'Upload not confirmed; file not available on this page'
        : PENDING_LABEL.lost
      : unconfirmed
        ? 'Upload not confirmed'
        : PENDING_LABEL[item.status];
  return (
    <li
      className="td-box grid gap-3"
      aria-labelledby={titleId}
      style={item.status === 'failed' || lost ? { borderColor: 'rgba(239, 100, 97, 0.5)' } : undefined}
    >
      <div className="flex min-w-0 gap-3">
        <Preview src={item.previewUrl} />
        <div className="grid min-w-0 flex-1 content-start gap-1">
          <p id={titleId} className="td-box-title break-all">
            Image {index + 1}: {item.fileName}
          </p>
          <p className="td-row-facts">
            <span>{formatBytes(sentSize(item).byteSize)}</span>
            <span role="status">{status}</span>
          </p>
          {item.error ? (
            <p className="td-error !mt-0" role="alert">
              {item.error}
            </p>
          ) : null}
          {stored ? (
            <p className="td-hint !mt-0">
              The server holds this file under its upload key. Use the stored image; it takes this row's place.
            </p>
          ) : lost ? (
            <p className="td-hint !mt-0">
              {item.uncertain
                ? 'The page changed before the server confirmed this upload. Reload uploaded images to find it by its key, or attach the same file again; either way its earlier upload key is kept, so the server stores one copy.'
                : 'The page changed before this file was uploaded. Attach the same file again to continue under its earlier upload key, or remove the row.'}
            </p>
          ) : unconfirmed ? (
            <p className="td-hint !mt-0">
              Reload uploaded images first to see whether it was stored. Retrying sends the same upload key, so the server
              keeps one copy either way.
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {stored ? (
          <button type="button" className="td-btn td-btn-sm" disabled={disabled} aria-label={`Use the stored image for ${item.fileName}`} onClick={onUseStored}>
            Use stored image
          </button>
        ) : null}
        {unconfirmed && !stored ? (
          <button type="button" className="td-btn td-btn-sm" disabled={disabled} onClick={onReloadStaged}>
            Go to Reload uploaded images
          </button>
        ) : null}
        {lost && !stored ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              disabled={disabled}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onReattach(file);
              }}
            />
            <button
              type="button"
              className={item.uncertain ? 'td-btn td-btn-sm td-btn-ghost' : 'td-btn td-btn-sm'}
              disabled={disabled}
              aria-label={`Attach ${item.fileName} again under its earlier upload key`}
              onClick={() => fileRef.current?.click()}
            >
              Attach the same file
            </button>
          </>
        ) : null}
        {canRetry ? (
          <button
            type="button"
            className={unconfirmed ? 'td-btn td-btn-sm td-btn-ghost' : 'td-btn td-btn-sm'}
            disabled={disabled}
            aria-label={`Retry uploading ${item.fileName}`}
            onClick={onRetry}
          >
            Retry
          </button>
        ) : null}
        <button
          type="button"
          className="td-btn td-btn-sm td-btn-danger"
          disabled={disabled || inFlight}
          aria-label={`Remove ${item.fileName} from the list`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
    </li>
  );
}
