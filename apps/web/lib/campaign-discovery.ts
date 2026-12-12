import type { Project, ProjectActivity } from '@multiplayer/server';

export type ExploreFilters = {
  q: string;
  kind: string;
  category: string;
  sort?: 'activity' | 'name';
};

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Use the same order before the landing takes its six projects and when browsing the full list. */
export function orderedProjects<T extends Pick<Project, 'id' | 'name' | 'slug'>>(
  projects: readonly T[],
  events: Record<string, ProjectActivity | null>,
  sort: ExploreFilters['sort'] = 'activity',
): T[] {
  const activity = (id: string) => Object.hasOwn(events, id) ? events[id] : null;
  return [...projects].sort((a, b) => {
    if (sort !== 'name') {
      const left = activity(a.id);
      const right = activity(b.id);
      if (left && right && left.at !== right.at) return right.at - left.at;
      if (!left && right) return 1;
      if (left && !right) return -1;
    }
    return byName.compare(a.name, b.name) || a.slug.localeCompare(b.slug, 'en');
  });
}

export function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export function exploreHref(filters: Partial<ExploreFilters>): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.category) params.set('category', filters.category);
  if (filters.sort === 'name') params.set('sort', 'name');
  const query = params.toString();
  return query ? `/projects?${query}` : '/projects';
}

/**
 * Explore lists every project the public can read. Kind and declared license are
 * separate facts shown beside each one. Public visibility is not a license grant,
 * so Explore classifies by visibility only.
 */
export function isPublicProject(project: { visibility: string }): boolean {
  return project.visibility === 'PUBLIC';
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
