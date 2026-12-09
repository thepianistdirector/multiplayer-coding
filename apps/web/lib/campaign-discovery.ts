export type ResourceEstimate = {
  min: number;
  max: number;
  basis: string;
  provenance: string;
};

export type CapacityComparison =
  | { kind: 'unknown' }
  | { kind: 'below'; difference: number }
  | { kind: 'within' }
  | { kind: 'above'; difference: number };

export type ExploreFilters = {
  q: string;
  kind: string;
  category: string;
  needs?: string;
  needKind?: string;
  skill?: string;
};

export function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export function exploreHref(filters: Partial<ExploreFilters>): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.category) params.set('category', filters.category);
  if (filters.needs) params.set('needs', filters.needs);
  if (filters.needKind) params.set('needKind', filters.needKind);
  if (filters.skill) params.set('skill', filters.skill);
  const query = params.toString();
  return query ? `/explore?${query}` : '/explore';
}

/**
 * Explore lists every project the public can read. Kind and declared license are
 * separate facts shown beside each one. Public visibility is not a license grant
 * and not a token campaign: crowdfunding needs an open-source project with a
 * public GitHub repository, which project reads do not expose, so Explore
 * classifies by visibility only and presents every public project as in
 * preparation.
 */
export function isPublicProject(project: { visibility: string }): boolean {
  return project.visibility === 'PUBLIC';
}

/** Earlier name kept for existing imports. Same visibility-only fact. */
export const isPublicCampaign = isPublicProject;

/**
 * The narrower public-and-open-source-kind fact, retained for existing consumers.
 * It decides nothing in Explore and is not crowdfunding eligibility: a kind is a
 * declaration, not an observed repository or license.
 */
export function isPublicOpenSource(project: { kind: string; visibility: string }): boolean {
  return project.kind === 'OPEN_SOURCE' && project.visibility === 'PUBLIC';
}

export function compareTheoreticalCapacity(
  capacity: number,
  estimate: ResourceEstimate | null,
): CapacityComparison {
  if (estimate === null) return { kind: 'unknown' };
  const safeCapacity = Number.isFinite(capacity) ? Math.max(0, Math.round(capacity)) : 0;
  if (safeCapacity < estimate.min) return { kind: 'below', difference: estimate.min - safeCapacity };
  if (safeCapacity > estimate.max) return { kind: 'above', difference: safeCapacity - estimate.max };
  return { kind: 'within' };
}

export function capacitySlider(estimate: ResourceEstimate | null): {
  min: number;
  max: number;
  step: number;
  initial: number;
} | null {
  if (estimate === null || estimate.max === 0) return null;
  const doubled = estimate.max > Number.MAX_SAFE_INTEGER / 2 ? Number.MAX_SAFE_INTEGER : estimate.max * 2;
  const max = Math.max(estimate.max, doubled);
  return {
    min: 0,
    max,
    // A unit step keeps saved bounds and the initial value exactly representable by
    // the native range input. Browsers otherwise snap values such as 50,000 to
    // 51,000 when a coarse step is anchored at zero.
    step: 1,
    initial: estimate.min,
  };
}

const INTEGER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatInteger(value: number): string {
  return INTEGER.format(value);
}

function formatMinutes(value: number): string {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatDeveloperRange(estimate: ResourceEstimate | null): string | null {
  if (estimate === null) return null;
  if (estimate.min === estimate.max) return formatMinutes(estimate.min);
  return `${formatMinutes(estimate.min)} - ${formatMinutes(estimate.max)}`;
}

export function firstStoryParagraph(source: string, fallback: string): string {
  for (const block of source.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const trimmed = block.trim();
    if (!trimmed || /^#{1,6}\s+/.test(trimmed)) continue;
    const text = plainInline(
      trimmed
        .split('\n')
        .map((line) => line.replace(/^(?:>\s?)+/, '').replace(/^(?:[-*+]|\d+[.)])\s+/, '').trim())
        .filter(Boolean)
        .join(' '),
    );
    if (text) return text;
  }
  return fallback;
}

// A link or image destination may hold one level of balanced parentheses and an optional "title".
const DESTINATION = String.raw`\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"\n]*")?\)`;
const IMAGE = new RegExp(String.raw`!\[[^\]\n]*\]` + DESTINATION, 'g');
const LINK = new RegExp(String.raw`\[([^\]\n]+)\]` + DESTINATION, 'g');

/**
 * Inline Markdown as reading text: emphasis, code and link markers removed, link text kept.
 * Code spans and bare URLs are set aside first so their contents stay exactly as written, and
 * underscores count as emphasis only at word boundaries (snake_case and __init__ in code stay).
 */
export function plainInline(text: string): string {
  const kept: string[] = [];
  const keep = (value: string) => `\uE000${kept.push(value) - 1}\uE000`;
  return text
    .replace(/\uE000/g, '')
    .replace(/`([^`\n]+)`/g, (_, code: string) => keep(code))
    .replace(IMAGE, '')
    .replace(LINK, (_, label: string) => label)
    .replace(/https?:\/\/[^\s<>*]+/g, (url) => keep(url))
    .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])__(?=\S)([^_\n]*?\S)__(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/\uE000(\d+)\uE000/g, (_, index: string) => kept[Number(index)]!)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Longest poll introduction the landing showcase prints before it cuts at a sentence or word. */
export const SHOWCASE_INTRO_MAX = 220;

const RECORD_ID = /\s*\((?:[a-z]+_)+[0-9a-f]{32}\)/g;

/**
 * A poll body as the showcase's one-paragraph introduction: the first paragraph with reading text,
 * without heading lines or parenthesised Tanduna record IDs (they are not links and mean nothing to a
 * reader), ending at the last whole sentence that fits, or at a word with an ellipsis. The full body
 * stays on the poll page that every control opens.
 */
export function showcaseIntro(body: string): string {
  let text = '';
  for (const block of body.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const prose = block
      .split('\n')
      .filter((line) => !/^\s*#{1,6}\s/.test(line))
      .join('\n');
    text = firstStoryParagraph(prose, '').replace(RECORD_ID, '').replace(/\s+/g, ' ').trim();
    if (text) break;
  }
  if (text.length <= SHOWCASE_INTRO_MAX) return text;
  // The segmenter also breaks after "e.g." and "i.e."; those never end a sentence here.
  const sentences: string[] = [];
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    const last = sentences.length - 1;
    if (last >= 0 && /\b(?:e\.g|i\.e)\.\s*$/i.test(sentences[last]!)) sentences[last] += segment;
    else sentences.push(segment);
  }
  let kept = '';
  for (const sentence of sentences) {
    if ((kept + sentence).trimEnd().length > SHOWCASE_INTRO_MAX) break;
    kept += sentence;
  }
  if (kept.trim()) return kept.trim();
  const head = text.slice(0, SHOWCASE_INTRO_MAX);
  const space = head.lastIndexOf(' ');
  return `${(space > 0 ? head.slice(0, space) : head).replace(/[\s,;:(—-]+$/u, '')}…`;
}
