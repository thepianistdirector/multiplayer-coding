'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clearProjectDraft, readProjectDraft } from '../../lib/project-create-form';
import {
  compareSelections,
  contentTypeLabel,
  errorMessageFrom,
  formatBytes,
  isProjectMediaList,
  mediaFieldId,
  mediaPreviewUrl,
  parseImageSelections,
  projectImagesUrl,
  selectionsEqual,
  selectionsOf,
  validateImageSelections,
  type ImageSelection,
  type ImageSelectionError,
  type ProjectMedia,
} from '../../lib/project-media-form';
import { ProjectImageEditor } from './ProjectImageEditor';
import { Tag } from './Tag';

type Notice =
  | { kind: 'saved' }
  | { kind: 'replaced' }
  | { kind: 'matched' }
  | { kind: 'compared' }
  | { kind: 'intentUsed' }
  | { kind: 'invalid'; list: string[]; items: ImageSelectionError[] }
  | { kind: 'conflict'; message: string }
  | { kind: 'rejected'; message: string }
  | { kind: 'uncertain'; message: string };

type Pending = 'saving' | 'loading' | null;

/** The server's gallery as last loaded for comparison. It is not the write baseline until the person resolves it. */
interface Comparison {
  images: ProjectMedia[];
  at: number;
}

/**
 * The image words and order kept on this device from creating the project, whose
 * presence in the saved gallery could not be confirmed. `selections` is the
 * intended list; `records` are the staged descriptions kept with it, for type
 * and size only.
 */
interface CreationIntent {
  selections: ImageSelection[];
  records: Map<string, ProjectMedia>;
  savedAt: number;
}

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * Gallery editor for an existing project. `initialImages` is the saved gallery
 * as the page read it; that snapshot is sent back as `expected` with every
 * ordinary save so the server can refuse to overwrite a newer gallery.
 *
 * On a 409 the local entries stay put. The newer gallery can be loaded for
 * comparison and is then shown beside the entries, image by image, with what
 * differs. Loading it does not move the write baseline: the ordinary Save
 * still sends the original snapshot and is refused again. The baseline moves
 * only through one of two deliberate choices: use the server's gallery, which
 * replaces the entries, or save the entries over the server's gallery after
 * confirming the comparison was read. When the loaded gallery already equals
 * the entries there is nothing to overwrite, so the baseline follows.
 *
 * With `creationDraftKey`, the draft kept on this device from creating the
 * project is read and its image words and order are shown read-only above the
 * editor, marked as not confirmed: the saved gallery may differ from them or
 * could not be read back. The saved gallery stays the editor's starting point. One explicit choice lays those words and that order over the saved
 * records in the editor, never on the server; another discards them. They stay
 * on the device until a gallery save succeeds or they are discarded.
 *
 * The public gallery changes only when the server confirms a save.
 */
export function ProjectImagesForm({
  projectSlug,
  initialImages,
  creationDraftKey,
}: {
  projectSlug: string;
  initialImages: ProjectMedia[];
  /** Exact actor-bound new-project draft key, supplied only on the creation recovery route. */
  creationDraftKey?: string;
}) {
  const [saved, setSaved] = useState<ProjectMedia[]>(initialImages);
  const [draft, setDraft] = useState<ProjectMedia[]>(initialImages);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [intent, setIntent] = useState<CreationIntent | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [imagesBusy, setImagesBusy] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);
  const comparisonRef = useRef<HTMLDivElement>(null);
  const active = useRef(true);
  const version = useRef(0);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (notice?.kind === 'compared') comparisonRef.current?.focus();
    else if (notice) noticeRef.current?.focus();
  }, [notice]);

  // The kept creation draft is read once per key. It is shown, never applied on its own.
  useEffect(() => {
    if (!creationDraftKey) {
      setIntent(null);
      return;
    }
    const kept = readProjectDraft(window.sessionStorage, creationDraftKey);
    if (!kept) {
      setIntent(null);
      return;
    }
    const selections = parseImageSelections(kept.values.imageDetails) ?? selectionsOf(kept.images);
    if (selections.length === 0) {
      setIntent(null);
      return;
    }
    setIntent({ selections, records: new Map(kept.images.map((image) => [image.id, image])), savedAt: kept.savedAt });
  }, [creationDraftKey]);

  const savedSelections = useMemo(() => selectionsOf(saved), [saved]);
  const draftSelections = useMemo(() => selectionsOf(draft), [draft]);
  const comparisonSelections = useMemo(() => (comparison ? selectionsOf(comparison.images) : null), [comparison]);
  const difference = useMemo(
    () => (comparisonSelections ? compareSelections(draftSelections, comparisonSelections) : null),
    [draftSelections, comparisonSelections],
  );
  const dirty = !selectionsEqual(savedSelections, draftSelections);
  const busy = pending !== null || imagesBusy;
  const onBusyChange = useCallback((value: boolean) => setImagesBusy(value), []);

  /* Kept creation intent laid over the saved records: only ids the gallery actually holds. */
  const savedById = useMemo(() => new Map(saved.map((image) => [image.id, image])), [saved]);
  const intentMissing = useMemo(
    () => (intent ? intent.selections.filter((selection) => !savedById.has(selection.id)) : []),
    [intent, savedById],
  );
  const intentMapped = useMemo<ProjectMedia[]>(
    () =>
      intent
        ? intent.selections.flatMap((selection) => {
            const record = savedById.get(selection.id);
            return record
              ? [{ ...record, altText: selection.altText, caption: selection.caption, isReference: selection.isReference }]
              : [];
          })
        : [],
    [intent, savedById],
  );
  const intentUsable = intent !== null && intentMissing.length === 0;
  const intentDrops = useMemo(() => {
    if (!intent) return 0;
    const ids = new Set(intent.selections.map((selection) => selection.id));
    return draft.filter((image) => !ids.has(image.id)).length;
  }, [intent, draft]);
  const intentDiffers = intent !== null && !selectionsEqual(draftSelections, selectionsOf(intentMapped));

  const forgetIntent = useCallback(() => {
    if (creationDraftKey) clearProjectDraft(window.sessionStorage, creationDraftKey);
    setIntent(null);
  }, [creationDraftKey]);

  const useIntent = () => {
    if (!intentUsable || busy) return;
    setDraft(intentMapped);
    setShowValidation(false);
    setNotice({ kind: 'intentUsed' });
  };

  const request = useCallback(
    async (method: 'GET' | 'PUT', payload?: unknown): Promise<{ status: number; body: unknown }> => {
      const response = await fetch(projectImagesUrl(projectSlug), {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers:
          payload === undefined
            ? { Accept: 'application/json' }
            : { Accept: 'application/json', 'Content-Type': 'application/json' },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const body: unknown = await response.json().catch(() => null);
      return { status: response.status, body };
    },
    [projectSlug],
  );

  /**
   * Sends the entries with `expected` as the gallery the server is believed to
   * hold. The ordinary save uses the original snapshot; the deliberate
   * overwrite uses the compared gallery, and only after confirmation.
   */
  const save = async (expected: ImageSelection[]) => {
    const validation = validateImageSelections(draftSelections);
    if (validation.list.length > 0 || validation.items.length > 0) {
      setShowValidation(true);
      setNotice({ kind: 'invalid', list: validation.list, items: validation.items });
      return;
    }
    const mine = ++version.current;
    setPending('saving');
    setNotice(null);
    try {
      const { status, body } = await request('PUT', { expected, images: draftSelections });
      if (!active.current || mine !== version.current) return;
      if (status === 409) {
        // Whatever was compared is out of date now; a fresh comparison is needed before any overwrite.
        setComparison(null);
        setOverwriteConfirmed(false);
        setNotice({
          kind: 'conflict',
          message: errorMessageFrom(
            body,
            'The gallery changed on the server after you opened it. Your entries are kept and nothing was saved.',
          ),
        });
        return;
      }
      if (status < 200 || status >= 300) {
        setNotice({ kind: 'rejected', message: errorMessageFrom(body, 'The server did not accept the gallery. Your entries are kept.') });
        return;
      }
      const images = (body as { images?: unknown } | null)?.images;
      if (!isProjectMediaList(images)) {
        setNotice({
          kind: 'uncertain',
          message: 'The server answered without a readable gallery. Your entries are kept; load the saved gallery to check what was stored.',
        });
        return;
      }
      setSaved(images);
      setDraft(images);
      setComparison(null);
      setOverwriteConfirmed(false);
      setShowValidation(false);
      // A confirmed save is the one outcome that settles the kept creation intent.
      forgetIntent();
      setNotice({ kind: 'saved' });
    } catch {
      if (!active.current || mine !== version.current) return;
      setNotice({
        kind: 'uncertain',
        message:
          'The connection failed before the server answered, so it is unknown whether the gallery was saved. Your entries are kept; load the saved gallery to check.',
      });
    } finally {
      if (active.current && mine === version.current) setPending(null);
    }
  };

  /**
   * `compare` shows the server's gallery beside the entries and leaves the
   * baseline alone unless the two already match. `replace` is the explicit
   * choice to take the server's gallery as both baseline and entries.
   */
  const load = async (mode: 'compare' | 'replace') => {
    const mine = ++version.current;
    setPending('loading');
    setNotice(null);
    try {
      const { status, body } = await request('GET');
      if (!active.current || mine !== version.current) return;
      const images = (body as { images?: unknown } | null)?.images;
      if (status < 200 || status >= 300 || !isProjectMediaList(images)) {
        setNotice({ kind: 'rejected', message: errorMessageFrom(body, 'The saved gallery could not be loaded. Your entries are kept.') });
        return;
      }
      if (mode === 'replace') {
        setSaved(images);
        setDraft(images);
        setComparison(null);
        setOverwriteConfirmed(false);
        setShowValidation(false);
        setNotice({ kind: 'replaced' });
        return;
      }
      const loaded = selectionsOf(images);
      if (compareSelections(draftSelections, loaded).same) {
        // Nothing differs, so nothing can be overwritten: the baseline may follow.
        setSaved(images);
        setDraft(images);
        setComparison(null);
        setOverwriteConfirmed(false);
        setNotice({ kind: 'matched' });
        return;
      }
      setComparison({ images, at: Date.now() });
      setOverwriteConfirmed(false);
      setNotice({ kind: 'compared' });
    } catch {
      if (!active.current || mine !== version.current) return;
      setNotice({ kind: 'rejected', message: 'The saved gallery could not be loaded. Your entries are kept.' });
    } finally {
      if (active.current && mine === version.current) setPending(null);
    }
  };

  const useServerGallery = () => {
    if (!comparison) return;
    setSaved(comparison.images);
    setDraft(comparison.images);
    setComparison(null);
    setOverwriteConfirmed(false);
    setShowValidation(false);
    setNotice({ kind: 'replaced' });
  };

  const saveOverServerGallery = () => {
    if (!comparisonSelections || !overwriteConfirmed || busy) return;
    void save(comparisonSelections);
  };

  const successKinds: Notice['kind'][] = ['saved', 'replaced', 'matched', 'intentUsed'];
  const noticeTone = notice && successKinds.includes(notice.kind) ? 'success' : 'danger';
  const noticeRole = notice && successKinds.includes(notice.kind) ? 'status' : 'alert';
  const draftById = useMemo(() => new Map(draft.map((image) => [image.id, image])), [draft]);

  return (
    <form
      noValidate
      aria-busy={busy || undefined}
      className="td-form mt-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void save(savedSelections);
      }}
    >
      {notice && notice.kind !== 'compared' ? (
        <div ref={noticeRef} tabIndex={-1} role={noticeRole} className="td-notice outline-none" data-tone={noticeTone}>
          {notice.kind === 'saved' ? (
            <p className="font-medium text-[var(--text-primary)]">Gallery saved. The project page shows these images now.</p>
          ) : null}
          {notice.kind === 'replaced' ? (
            <p className="font-medium text-[var(--text-primary)]">
              Your entries now match the saved gallery. Nothing was written to the server.
            </p>
          ) : null}
          {notice.kind === 'matched' ? (
            <p className="font-medium text-[var(--text-primary)]">
              The saved gallery matches your entries exactly. Nothing differs, so there is nothing to resolve.
            </p>
          ) : null}
          {notice.kind === 'intentUsed' ? (
            <p className="font-medium text-[var(--text-primary)]">
              The earlier image details are in the editor now. Nothing is saved until you save the gallery.
            </p>
          ) : null}
          {notice.kind === 'invalid' ? (
            <>
              <p className="font-medium text-[var(--text-primary)]">
                {notice.list.length + notice.items.length === 1
                  ? 'One thing to fix'
                  : `${notice.list.length + notice.items.length} things to fix`}{' '}
                before the gallery can be saved.
              </p>
              <ul className="grid gap-1">
                {notice.list.map((message) => (
                  <li key={message}>{message}</li>
                ))}
                {notice.items.map((item) => (
                  <li key={`${item.id}:${item.part}`}>
                    <a href={`#${mediaFieldId(item.id, item.part)}`}>{item.message}</a>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {notice.kind === 'conflict' ? (
            <>
              <p className="font-medium text-[var(--text-primary)]">The gallery changed on the server.</p>
              <p>{notice.message}</p>
              <p>
                Load the saved gallery to see what changed. Your entries stay, and nothing is written until you choose which
                version to keep.
              </p>
              <div className="td-form-actions mt-1">
                <button type="button" className="td-btn td-btn-sm" disabled={busy} onClick={() => void load('compare')}>
                  Load the saved gallery to compare
                </button>
                <button type="button" className="td-btn td-btn-ghost td-btn-sm" disabled={busy} onClick={() => void load('replace')}>
                  Replace my entries with the saved gallery
                </button>
              </div>
            </>
          ) : null}
          {notice.kind === 'rejected' || notice.kind === 'uncertain' ? (
            <>
              <p className="font-medium text-[var(--text-primary)]">
                {notice.kind === 'uncertain' ? 'The save was not confirmed.' : 'The gallery was not saved.'}
              </p>
              <p>{notice.message}</p>
              {notice.kind === 'uncertain' ? (
                <div className="td-form-actions mt-1">
                  <button type="button" className="td-btn td-btn-sm" disabled={busy} onClick={() => void load('compare')}>
                    Load the saved gallery to compare
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
          <Link href={`/projects/${projectSlug}`} target="_blank" rel="noreferrer">
            View the saved project page in another tab
          </Link>
        </div>
      ) : null}

      {comparison && difference ? (
        <div
          ref={comparisonRef}
          tabIndex={-1}
          role="region"
          aria-labelledby="gallery-comparison-title"
          className="td-notice outline-none"
          data-tone="danger"
        >
          <p id="gallery-comparison-title" className="font-medium text-[var(--text-primary)]">
            The saved gallery differs from your entries.
            <span className="font-normal text-[var(--text-muted)]">
              {' '}
              Loaded at <span suppressHydrationWarning>{TIME.format(new Date(comparison.at))}</span>
            </span>
          </p>
          <ul className="grid gap-1">
            {difference.added.length > 0 ? (
              <li>
                {difference.added.length === 1 ? 'One image is on the server' : `${difference.added.length} images are on the server`}{' '}
                but not in your entries.
              </li>
            ) : null}
            {difference.removed.length > 0 ? (
              <li>
                {difference.removed.length === 1 ? 'One image is in your entries' : `${difference.removed.length} images are in your entries`}{' '}
                but not on the server.
              </li>
            ) : null}
            {difference.changed.length > 0 ? (
              <li>
                {difference.changed.length === 1
                  ? 'One image has different alt text, caption or reference mark'
                  : `${difference.changed.length} images have different alt text, caption or reference mark`}{' '}
                on the server.
              </li>
            ) : null}
            {difference.reordered ? <li>The shared images are in a different order on the server.</li> : null}
          </ul>
          <ol className="m-0 grid list-none gap-2 p-0" aria-label="Saved gallery on the server, in its order">
            {comparison.images.map((image, index) => {
              const mine = draftById.get(image.id);
              const note = !mine
                ? 'Not in your entries'
                : difference.changed.includes(image.id)
                  ? 'Your words differ'
                  : 'Same as your entry';
              return (
                <li key={image.id} className="flex min-w-0 flex-wrap items-center gap-3">
                  <a
                    href={mediaPreviewUrl(image.id)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open server image ${index + 1} at full size in a new tab: ${image.altText || 'no alt text'}`}
                    className="block flex-none overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                    style={{ width: 56, height: 56 }}
                  >
                    <img src={mediaPreviewUrl(image.id)} alt="" className="h-full w-full object-cover" draggable={false} />
                  </a>
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] leading-[1.45] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      <span>Server image {index + 1}</span>
                      {index === 0 ? <Tag tone="accent">Cover</Tag> : null}
                      {image.isReference ? <Tag tone="muted">Concept reference</Tag> : null}
                      <Tag tone={mine ? 'muted' : 'success'}>{note}</Tag>
                    </p>
                    <p className="m-0 text-[12.5px] leading-[1.45] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {image.altText.trim() ? image.altText : <span className="text-[var(--text-muted)]">No alt text</span>}
                      {image.caption.trim() ? <> · {image.caption}</> : null}
                    </p>
                    <p className="td-row-facts">
                      <span>{contentTypeLabel(image.contentType)}</span>
                      <span>{formatBytes(image.byteSize)}</span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          {difference.added.length > 0 || difference.removed.length > 0 ? (
            <p className="td-hint !mt-0">
              Saving your entries over the server's gallery
              {difference.added.length > 0
                ? ` removes the ${difference.added.length === 1 ? 'image' : `${difference.added.length} images`} only the server has`
                : ''}
              {difference.added.length > 0 && difference.removed.length > 0 ? ' and' : ''}
              {difference.removed.length > 0
                ? ` keeps the ${difference.removed.length === 1 ? 'image' : `${difference.removed.length} images`} only your entries have`
                : ''}
              . Your words and order win everywhere.
            </p>
          ) : (
            <p className="td-hint !mt-0">Saving your entries over the server's gallery makes your words and order the saved ones.</p>
          )}
          <div className="grid gap-2">
            <button type="button" className="td-btn td-btn-sm justify-self-start" disabled={busy} onClick={useServerGallery}>
              Use the server's gallery and discard my entries
            </button>
            <label htmlFor="gallery-overwrite-confirm" className="td-choice">
              <input
                id="gallery-overwrite-confirm"
                type="checkbox"
                checked={overwriteConfirmed}
                disabled={busy}
                onChange={(event) => setOverwriteConfirmed(event.target.checked)}
              />
              <span className="min-w-0">
                <span className="td-choice-title">I have compared the two and want my entries to replace the server's gallery</span>
                <span className="td-choice-body">The saved gallery above is what will be overwritten.</span>
              </span>
            </label>
            <button
              type="button"
              className="td-btn td-btn-sm td-btn-danger justify-self-start"
              disabled={busy || !overwriteConfirmed}
              onClick={saveOverServerGallery}
            >
              {pending === 'saving' ? 'Saving…' : "Save my entries over the server's gallery"}
            </button>
          </div>
          <Link href={`/projects/${projectSlug}`} target="_blank" rel="noreferrer">
            View the saved project page in another tab
          </Link>
        </div>
      ) : null}

      {intent ? (
        <section aria-labelledby="creation-intent-title" className="td-box grid gap-3">
          <div className="grid gap-1">
            <p id="creation-intent-title" className="td-box-title">
              Image details from creating the project
              <span className="font-normal text-[var(--text-muted)]">
                {' '}
                · kept on this device at <span suppressHydrationWarning>{TIME.format(new Date(intent.savedAt))}</span>
              </span>
            </p>
            <p className="td-hint !mt-0">
              These words and this order were entered while creating the project. Whether the saved gallery holds them
              could not be confirmed: it may differ, or it could not be read back. The editor below starts from what is
              saved now; review it before using these details. Nothing here changes the gallery until you choose to use
              them and then save.
            </p>
          </div>
          <ol className="m-0 grid list-none gap-2 p-0" aria-label="Image details entered while creating the project, in their order">
            {intent.selections.map((selection, index) => {
              const record = savedById.get(selection.id) ?? intent.records.get(selection.id) ?? null;
              const inGallery = savedById.has(selection.id);
              return (
                <li key={selection.id} className="flex min-w-0 flex-wrap items-center gap-3">
                  {inGallery ? (
                    <a
                      href={mediaPreviewUrl(selection.id)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open earlier image ${index + 1} at full size in a new tab: ${selection.altText || 'no alt text'}`}
                      className="block flex-none overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                      style={{ width: 56, height: 56 }}
                    >
                      <img src={mediaPreviewUrl(selection.id)} alt="" className="h-full w-full object-cover" draggable={false} />
                    </a>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex flex-none items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-muted)]"
                      style={{ width: 56, height: 56 }}
                    >
                      No image
                    </div>
                  )}
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] leading-[1.45] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      <span>Earlier image {index + 1}</span>
                      {index === 0 ? <Tag tone="accent">Cover</Tag> : null}
                      {selection.isReference ? <Tag tone="muted">Concept reference</Tag> : null}
                      <Tag tone={inGallery ? 'success' : 'warning'}>{inGallery ? 'In the saved gallery' : 'Not in the saved gallery'}</Tag>
                    </p>
                    <p className="m-0 text-[12.5px] leading-[1.45] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {selection.altText.trim() ? selection.altText : <span className="text-[var(--text-muted)]">No alt text</span>}
                      {selection.caption.trim() ? <> · {selection.caption}</> : null}
                    </p>
                    {record ? (
                      <p className="td-row-facts">
                        <span>{contentTypeLabel(record.contentType)}</span>
                        <span>{formatBytes(record.byteSize)}</span>
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          {intentMissing.length > 0 ? (
            <p className="td-error !mt-0">
              {intentMissing.length === 1
                ? 'One of these images is not in the saved gallery'
                : `${intentMissing.length} of these images are not in the saved gallery`}
              , so the earlier details cannot be laid over it automatically. An upload cannot be restored from here. The
              words above stay listed to copy by hand.
            </p>
          ) : intentDiffers ? (
            <p className="td-hint !mt-0">
              Using the earlier details replaces the entries and their order in the editor below
              {intentDrops > 0
                ? `, and leaves out ${intentDrops === 1 ? 'one image' : `${intentDrops} images`} that ${intentDrops === 1 ? 'is' : 'are'} in the editor now; ${intentDrops === 1 ? 'it' : 'they'} would leave the gallery when you save`
                : ''}
              . Nothing is saved until you save the gallery.
            </p>
          ) : (
            <p className="td-hint !mt-0">The editor already holds exactly these details.</p>
          )}
          <div className="td-form-actions">
            <button type="button" className="td-btn td-btn-sm" disabled={busy || !intentUsable} onClick={useIntent}>
              Use earlier image details in this editor
            </button>
            <button type="button" className="td-btn td-btn-ghost td-btn-sm" disabled={busy} onClick={forgetIntent}>
              Discard earlier image details
            </button>
          </div>
          <p className="td-hint !mt-0">
            These details stay on this device until the gallery is saved or they are discarded. Leaving, reloading or a
            failed save keeps them.
          </p>
        </section>
      ) : null}

      <div className="grid gap-2">
        <h2 className="td-legend m-0">Gallery</h2>
        <p className="td-hint !mt-0">
          The first image is the cover on the project page. Removing an attached image takes effect when you save.
        </p>
      </div>

      <ProjectImageEditor
        value={draft}
        onChange={setDraft}
        disabled={pending !== null}
        onBusyChange={onBusyChange}
        showValidation={showValidation}
      />

      <div className="grid gap-2">
        <div className="td-form-actions">
          <button type="submit" className="td-btn td-btn-primary" disabled={busy || !dirty}>
            {pending === 'saving' ? 'Saving…' : 'Save gallery'}
          </button>
          <Link href={`/projects/${projectSlug}/settings`} className="td-btn td-btn-ghost">
            Cancel
          </Link>
        </div>
        <p className="td-hint !mt-0" role="status">
          {imagesBusy
            ? 'Wait for the images to finish.'
            : comparison
              ? 'The server holds a newer gallery. Save gallery will be refused until you resolve the comparison above.'
              : dirty
                ? 'Unsaved changes. The project page still shows the saved gallery.'
                : 'No changes since the last save.'}
        </p>
      </div>

      <div className="grid gap-2 border-t border-[var(--border-subtle)] pt-5">
        <p className="td-hint !mt-0">To start again from what is saved, replace the entries above.</p>
        <button type="button" className="td-btn td-btn-ghost justify-self-start" disabled={busy} onClick={() => void load('replace')}>
          {pending === 'loading' ? 'Loading…' : 'Replace entries with saved gallery'}
        </button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {pending === 'saving' ? 'Saving gallery' : pending === 'loading' ? 'Loading saved gallery' : ''}
      </span>
    </form>
  );
}
