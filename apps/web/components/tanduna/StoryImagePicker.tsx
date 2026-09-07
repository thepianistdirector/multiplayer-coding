'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { mediaLabel, mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';

/**
 * Places one of a project's own images in a story field.
 *
 * The picker lists the images the caller supplies (the saved gallery on the
 * story editor, the selected or staged images on the create form), and an
 * explicit button hands the caller a Markdown image marker for the chosen one:
 * `![Image](/api/v1/project-media/ID)`. The caller appends it to the end of its
 * own field; nothing here writes, uploads, saves or touches a textarea. The
 * public page renders the marker as the saved image with its saved alt text and
 * caption, so the marker's label is only a placeholder word.
 *
 * When given `imagesHref`, the picker links to the images page, with or without
 * images to offer, with a reminder to save story edits first because following
 * the link leaves the form. Removing a marker from the text only removes the
 * placement; the image itself stays attached until it is removed on the images
 * page.
 */
export function StoryImagePicker({
  images,
  disabled = false,
  imagesHref,
  onInsert,
}: {
  images: readonly ProjectMedia[];
  disabled?: boolean;
  /** Where images are managed and uploaded, offered when the list is empty. */
  imagesHref?: string;
  /** Receives the Markdown marker for the chosen image; the caller appends it. */
  onInsert: (markdown: string) => void;
}) {
  const baseId = useId();
  const selectId = `${baseId}-image`;
  const hintId = `${baseId}-hint`;
  const [selectedId, setSelectedId] = useState<string>('');
  // A selection whose image was removed or reordered away falls back to the first image,
  // so the button never inserts an id that is not in the list.
  const selected = images.find((image) => image.id === selectedId) ?? images[0] ?? null;

  if (images.length === 0) {
    return (
      <p className="td-hint" id={hintId}>
        No images to place yet.{' '}
        {imagesHref ? (
          <>
            Save your story edits first, then{' '}
            <Link className="td-link" href={imagesHref}>
              upload or manage images
            </Link>
            .
          </>
        ) : (
          'Select images below to place one in the text.'
        )}
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="grid min-w-0 flex-1 gap-1">
        <label className="td-label" htmlFor={selectId}>
          Place an image
        </label>
        <select
          id={selectId}
          className="td-input w-full"
          value={selected?.id ?? ''}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={(event) => setSelectedId(event.currentTarget.value)}
        >
          {images.map((image, index) => (
            <option key={image.id} value={image.id}>
              {mediaLabel(image, index)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="td-btn td-btn-sm !min-h-[44px]"
        disabled={disabled || selected === null}
        onClick={() => {
          if (selected) onInsert(storyImageMarker(selected.id));
        }}
      >
        Insert image
      </button>
      <p className="td-hint basis-full !mt-0" id={hintId}>
        Inserted at the end of this field, on its own line. The public page shows it with its saved alt text
        and caption. Removing the line removes the placement only; the image stays attached until it is removed
        on the images page.
        {imagesHref ? (
          <>
            {' '}
            To add or replace images, save your story edits first, then{' '}
            <Link className="td-link" href={imagesHref}>
              upload or manage images
            </Link>
            .
          </>
        ) : null}
      </p>
    </div>
  );
}

/** The Markdown marker the public story renderer recognises for one saved image. */
export function storyImageMarker(id: string): string {
  return `![Image](${mediaPreviewUrl(id)})`;
}

/**
 * Appends a block of Markdown to the end of a field's text, separated by a blank
 * line and ending with a line break. The existing text is never rewritten: every
 * byte of it, including blank whitespace and CRLF endings, stays as typed, and
 * only the separator adapts to what the text already ends with. A field with no
 * characters at all simply becomes the block.
 */
export function appendMarkdownBlock(current: string, block: string): string {
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  // Only a truly empty field becomes the block alone; whitespace is kept byte for byte.
  if (current.length === 0) return `${block}${eol}`;
  const separator = current.endsWith(`${eol}${eol}`) || current.endsWith('\n\n')
    ? ''
    : current.endsWith('\n')
      ? eol
      : `${eol}${eol}`;
  return `${current}${separator}${block}${eol}`;
}
