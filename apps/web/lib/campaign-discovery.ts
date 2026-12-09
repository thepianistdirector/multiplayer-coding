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
  const paragraph = source
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block.length > 0 && !/^#{1,6}\s+/.test(block) && !/^!\[[^\]\n]*\]\(\/api\/v1\/project-media\/[A-Za-z0-9_-]+\)$/.test(block));
  if (!paragraph) return fallback;
  return plainInline(
    paragraph
      .split('\n')
      .map((line) => line.replace(/^(?:>\s?)+/, '').replace(/^(?:[-*+]|\d+[.)])\s+/, '').trim())
      .filter(Boolean)
      .join(' '),
  );
}

/** Inline Markdown as reading text: emphasis, code and link markers removed, link text kept. */
export function plainInline(text: string): string {
  return text
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
