import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { MEDIA_API_BASE, mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import { Tag } from './Tag';

/**
 * Minimal, safe rendering of a Markdown description: headings, bullet lists and
 * paragraphs, with the ordinary inline forms a saved story uses (links, inline
 * code, bold and italic) rendered as real elements. No HTML is ever injected:
 * everything is a React text node or a React element built here. Anything the
 * inline pass does not recognise stays as written. A closed fence renders as a
 * code block; an unclosed one stays as written.
 *
 * Image markers are an opt-in for project story callers only. When a caller
 * passes `images`, a paragraph that is exactly one marker for a project's own
 * saved image, `![label](/api/v1/project-media/ID)`, renders that image as a
 * figure if the id is in the supplied list, using the saved alt text, caption
 * and reference mark rather than the marker's label; a marker whose id is not
 * in the list renders a short note and requests nothing. Callers that omit
 * `images` (task, proposal and publication briefs) get the earlier rendering
 * for every paragraph, marker-shaped or not. Markdown images pointing anywhere
 * else always keep their earlier behaviour: they stay as written and no
 * external picture is ever loaded.
 */
type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[]; ordered?: true }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; text: string };

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/**
 * Blocks separated by blank lines. Inside one block, a heading line, a run of
 * bullet lines (`-`, `*`, `+`) or numbered lines (`1.`), and the plain lines
 * between them each become their own block, so a heading followed directly by
 * text, or a sentence introducing a list, render as written. An indented line
 * after a list item continues that item. A closed fence becomes one code block
 * holding its lines as written; the lines around it parse as usual. A fence that
 * never closes stays one paragraph, as written.
 */
export function parseBlocks(source: string, skipHeading?: string): Block[] {
  const blocks: Block[] = [];
  // Blank lines separate blocks, except inside a fence, which stays one block as written.
  const chunks: string[] = [];
  let current: string[] = [];
  // The opening fence's backtick count; a fence closes only on a backtick-only line at least that long.
  let fenceLength = 0;
  const flushChunk = () => {
    const chunk = current.join('\n').trim();
    if (chunk.length > 0) chunks.push(chunk);
    current = [];
  };
  for (const line of source.replace(/\r\n/g, '\n').split('\n')) {
    const opener = /^\s*(`{3,})/.exec(line)?.[1]?.length ?? 0;
    const closer = /^\s*(`{3,})\s*$/.exec(line)?.[1]?.length ?? 0;
    if (fenceLength === 0 && opener === 0 && line.trim() === '') {
      flushChunk();
      continue;
    }
    current.push(line);
    if (fenceLength === 0) fenceLength = opener;
    else if (closer >= fenceLength) fenceLength = 0;
  }
  flushChunk();
  for (const chunk of chunks) {
    const lines = chunk.split('\n');
    let outside: string[] = [];
    for (let index = 0; index < lines.length; index += 1) {
      const opener = /^\s*(`{3,})/.exec(lines[index] ?? '')?.[1]?.length ?? 0;
      if (opener === 0) {
        outside.push(lines[index] ?? '');
        continue;
      }
      const close = lines.findIndex((line, at) => at > index && (/^\s*(`{3,})\s*$/.exec(line)?.[1]?.length ?? 0) >= opener);
      pushLines(outside);
      outside = [];
      if (close === -1) {
        blocks.push({ kind: 'paragraph', text: lines.slice(index).join('\n') });
        break;
      }
      blocks.push({ kind: 'code', text: lines.slice(index + 1, close).join('\n') });
      index = close;
    }
    pushLines(outside);
  }
  return blocks;

  function pushLines(chunkLines: string[]) {
    let paragraph: string[] = [];
    let list: { items: string[]; ordered: boolean } | null = null;
    const flushParagraph = () => {
      if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
      paragraph = [];
    };
    const flushList = () => {
      if (list) blocks.push(list.ordered ? { kind: 'list', items: list.items, ordered: true } : { kind: 'list', items: list.items });
      list = null;
    };
    for (const line of chunkLines) {
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      if (heading) {
        flushParagraph();
        flushList();
        const text = (heading[1] ?? '').trim();
        if (!(skipHeading && text.toLowerCase() === skipHeading.toLowerCase())) blocks.push({ kind: 'heading', text });
        continue;
      }
      const numbered = NUMBERED.exec(line);
      const bullet = numbered ? null : BULLET.exec(line);
      if (numbered || bullet) {
        flushParagraph();
        const ordered = numbered !== null;
        if (list && list.ordered !== ordered) flushList();
        list ??= { items: [], ordered };
        list.items.push(((numbered ?? bullet)?.[1] ?? '').trim());
        continue;
      }
      const current: { items: string[]; ordered: boolean } | null = list;
      if (current && /^\s+\S/.test(line) && current.items.length) {
        current.items[current.items.length - 1] += ` ${line.trim()}`;
        continue;
      }
      flushList();
      paragraph.push(line);
    }
    flushParagraph();
    flushList();
  }
}

/** Text of everything except headings, used to detect a description that only repeats the tagline. */
export function markdownBodyText(source: string, skipHeading?: string): string {
  return parseBlocks(source, skipHeading)
    .filter((block) => block.kind !== 'heading')
    .map((block) => (block.kind === 'list' ? block.items.join(' ') : block.text))
    .join(' ')
    .trim();
}

/*
 * Inline forms, in the order tried at any one position: `code`, [text](url),
 * <url>, a bare http(s) URL, **strong** or __strong__, then *em* or _em_, then a
 * backslash escape such as \\_ or \\[, which shows the character without the backslash.
 * Underscore emphasis needs a non-word character on both sides so identifiers
 * such as snake_case stay intact; none of the forms may span a line break.
 */
const INLINE =
  /(`[^`\n]+`)|(\[[^\]\n]+\]\([^)\s]+\))|(<https?:\/\/[^\s>]+>)|(https?:\/\/[^\s<>()[\]]+)|(\*\*[^*\n]+\*\*|(?<![\w_])__[^_\n]+__(?![\w_]))|((?<![\w*])\*[^*\n]+\*(?![\w*])|(?<![\w_])_[^_\n]+_(?![\w_]))|(\\[\\`*_{}[\]()#+\-.!|>~])/g;

/** Shared look for a link inside saved prose: readable at the body colour, underlined, and breakable at any width. */
const LINK_CLASS =
  'text-[var(--text-primary)] underline decoration-[color:var(--border-strong)] underline-offset-[3px] hover:decoration-current [overflow-wrap:anywhere]';
/** Shared look for inline code: a quiet chip at the surrounding size, never wider than its line. */
const CODE_CLASS = 'rounded px-1 py-px text-[0.92em] text-[var(--text-primary)] bg-[rgba(255,255,255,0.06)] [overflow-wrap:anywhere]';

/**
 * One paragraph's worth of inline Markdown as React nodes. Recognised links
 * become anchors, code becomes `<code>`, emphasis becomes `<strong>`/`<em>`;
 * everything else is returned as the text it was, so no content is lost. Links
 * inside a link label stay literal, which keeps anchors from nesting.
 */
export function renderInline(text: string, allowLinks = true): ReactNode[] {
  // A fence is block syntax; the inline pass leaves the whole chunk as written.
  if (text.includes('```')) return [text];
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const raw = match[0] ?? '';
    nodes.push(inlineNode(raw, match, nodes.length, allowLinks));
    last = index + raw.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** Inline Markdown rendered in place, for a paragraph the caller owns. */
export function InlineMarkdown({ text }: { text: string }) {
  return <>{renderInline(text)}</>;
}
function inlineNode(raw: string, match: RegExpMatchArray, key: number, allowLinks: boolean): ReactNode {
  const [, code, link, autolink, bare, strong, , escaped] = match;
  if (escaped) return raw.slice(1);
  if (code) {
    return (
      <code key={key} className={CODE_CLASS}>
        {raw.slice(1, -1)}
      </code>
    );
  }
  if (link) {
    if (!allowLinks) return raw;
    const close = raw.indexOf('](');
    return anchor(raw.slice(close + 2, -1), raw.slice(1, close), raw, key);
  }
  if (autolink) return allowLinks ? anchor(raw.slice(1, -1), null, raw, key) : raw;
  if (bare) {
    if (!allowLinks) return raw;
    // Sentence punctuation after a bare URL belongs to the sentence, not the address.
    const href = raw.replace(/[.,;:!?'"]+$/, '');
    return (
      <Fragment key={key}>
        {anchor(href, null, href, key)}
        {raw.slice(href.length)}
      </Fragment>
    );
  }
  if (strong) return <strong key={key}>{renderInline(raw.slice(2, -2), allowLinks)}</strong>;
  return <em key={key}>{renderInline(raw.slice(1, -1), allowLinks)}</em>;
}

/**
 * A link for an http(s), mailto or site-relative address; any other address is
 * not a link this renderer understands, so its source stays as written. A label
 * that only repeats the address is shown without the scheme, which reads better
 * in a narrow column and keeps the accessible name meaningful.
 */
function anchor(href: string, label: string | null, source: string, key: number): ReactNode {
  if (!isLinkable(href)) return source;
  const text =
    label === null || label === href || label === href.replace(/\/$/, '') ? shortLabel(href) : renderInline(label, false);
  if (href.startsWith('/')) {
    return (
      <Link key={key} href={href} className={LINK_CLASS}>
        {text}
      </Link>
    );
  }
  return (
    <a key={key} href={href} className={LINK_CLASS} rel="noreferrer">
      {text}
    </a>
  );
}

function isLinkable(href: string): boolean {
  return (
    /^https?:\/\/[^\s/]+/i.test(href) ||
    /^mailto:[^\s@]+@[^\s@]+$/i.test(href) ||
    (href.startsWith('/') && !href.startsWith('//'))
  );
}

function shortLabel(href: string): string {
  return href.replace(/^(https?:\/\/|mailto:)/i, '').replace(/\/$/, '');
}

/*
 * A standalone image marker for a saved project image: the whole paragraph is
 * `![label](/api/v1/project-media/ID)`, with a plain id of letters, digits,
 * underscores and hyphens. The label is ignored; the saved words are used.
 */
const IMAGE_MARKER = new RegExp(
  `^!\\[[^\\]\\n]*\\]\\(${MEDIA_API_BASE.replace(/[/.]/g, '\\$&')}/([A-Za-z0-9_-]+)\\)$`,
);

/** The scoped image id a paragraph refers to, or null when it is ordinary text. */
export function storyImageMarkerId(paragraph: string): string | null {
  const match = IMAGE_MARKER.exec(paragraph.trim());
  return match?.[1] ?? null;
}

const ATTACHED_IMAGE_NOTE = 'Image no longer attached.';

/**
 * One saved image placed in the story, in the same shape as the gallery cover
 * figure: the picture links to the file, the caption carries the saved words
 * and the concept-reference mark only when the maintainers set it.
 */
function AttachedImage({ image }: { image: ProjectMedia }) {
  const caption = image.caption.trim();
  const url = mediaPreviewUrl(image.id);
  return (
    <figure className="m-0 grid min-w-0 gap-2">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="block overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        aria-label={`Open the image at full size in a new tab: ${image.altText}`}
      >
        <img
          src={url}
          alt={image.altText}
          className="block h-auto w-full"
          style={{ maxHeight: 520, objectFit: 'contain' }}
          loading="lazy"
          decoding="async"
        />
      </a>
      {caption || image.isReference ? (
        <figcaption className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
          {image.isReference ? (
            <Tag tone="muted" dot={false}>
              Concept reference
            </Tag>
          ) : null}
          {caption ? <span className="min-w-0 [overflow-wrap:anywhere]">{caption}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

export function PlainMarkdown({
  source,
  skipHeading,
  images,
}: {
  source: string;
  skipHeading?: string;
  /**
   * Opt-in project story context: the project's own saved images. When given,
   * a marker naming one of them renders the picture and a marker naming any
   * other id renders the detached note, even for an empty list. When omitted
   * (task, proposal and publication briefs), markers are not recognised at all
   * and every paragraph keeps its earlier inline rendering.
   */
  images?: readonly ProjectMedia[];
}) {
  const nodes: ReactNode[] = parseBlocks(source, skipHeading).map((block, index) => {
    if (block.kind === 'heading') return <h3 key={index}>{renderInline(block.text)}</h3>;
    if (block.kind === 'code')
      return (
        <pre key={index}>
          <code>{block.text}</code>
        </pre>
      );
    if (block.kind === 'list') {
      const items = block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>);
      return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
    }
    if (images !== undefined) {
      const markerId = storyImageMarkerId(block.text);
      if (markerId !== null) {
        const image = images.find((candidate) => candidate.id === markerId);
        if (image) return <AttachedImage key={index} image={image} />;
        return (
          <p key={index} className="text-[var(--text-muted)]">
            {ATTACHED_IMAGE_NOTE}
          </p>
        );
      }
    }
    return <p key={index}>{renderInline(block.text)}</p>;
  });
  return <div className="td-prose">{nodes}</div>;
}
