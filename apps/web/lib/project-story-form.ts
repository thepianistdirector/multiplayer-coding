import type { AppContract, ProjectCampaignContentSnapshot } from '@multiplayer/server';
type ProjectCampaignContentView = Awaited<ReturnType<AppContract['getProjectCampaignContent']>>;
import { isDomainError } from '@multiplayer/domain';
import { isFrameworkControlError } from './conversation-form';

export type ProjectStoryContent = ProjectCampaignContentSnapshot;
export type ProjectStoryError = { field: string; message: string };
export type ProjectStoryState =
  | { status: 'idle' }
  | { status: 'saved' | 'loaded'; content: ProjectStoryContent }
  | {
      status: 'invalid' | 'rejected' | 'uncertain';
      content: ProjectStoryContent;
      expected: ProjectStoryContent;
      sectionSources: string[];
      linkSources: string[];
      message: string;
      errors?: ProjectStoryError[];
    };
export type ProjectStoryAction = (
  previous: ProjectStoryState,
  data: FormData,
) => Promise<ProjectStoryState>;
export const STORY_LIMITS = {
  description: 100000,
  sections: 20,
  heading: 160,
  body: 20000,
  links: 20,
  label: 120,
  url: 2048,
  bytes: 300000,
};
export function storyContent(view: ProjectCampaignContentView): ProjectStoryContent {
  return {
    descriptionMarkdown: view.project.descriptionMarkdown,
    storySections: view.storySections,
    links: view.links,
  };
}
export function isStoryContent(value: unknown): value is ProjectStoryContent {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.descriptionMarkdown === 'string' &&
    (item.storySections === null ||
      (Array.isArray(item.storySections) &&
        item.storySections.every(
          (row) => row && typeof row.heading === 'string' && typeof row.bodyMarkdown === 'string',
        ))) &&
    (item.links === null ||
      (Array.isArray(item.links) &&
        item.links.every(
          (row) => row && typeof row.label === 'string' && typeof row.url === 'string',
        )))
  );
}
const empty: ProjectStoryContent = { descriptionMarkdown: '', storySections: null, links: null };
const text = (data: FormData, field: string) => {
  const value = data.get(field);
  return typeof value === 'string' ? value : '';
};
const entries = (data: FormData, field: string) =>
  data.getAll(field).map((value) => (typeof value === 'string' ? value : ''));
const lineEndings = (value: string) => value.replace(/\r\n?/g, '\n');
function retained(value: string, previous?: string): string {
  return previous !== undefined && lineEndings(value) === lineEndings(previous) ? previous : value;
}
function sourceIndex(value?: string): number | null {
  return value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;
}
/** The expected snapshot keeps exact saved bytes; native line endings do not rewrite untouched text. */
export function readProjectStory(data: FormData): {
  expected: ProjectStoryContent;
  content: ProjectStoryContent;
  validExpected: boolean;
  sectionSources: string[];
  linkSources: string[];
} {
  let expected: ProjectStoryContent = empty;
  let validExpected = false;
  try {
    const parsed: unknown = JSON.parse(text(data, 'expected'));
    if (isStoryContent(parsed)) {
      expected = parsed;
      validExpected = true;
    }
  } catch {
    /* Show a recoverable editor error. */
  }
  const headings = entries(data, 'sectionHeading'),
    bodies = entries(data, 'sectionBody'),
    sectionSources = entries(data, 'sectionSource');
  const labels = entries(data, 'linkLabel'),
    urls = entries(data, 'linkUrl'),
    linkSources = entries(data, 'linkSource');
  const sections = headings.map((heading, index) => {
    const source = sourceIndex(sectionSources[index]);
    const previous = source === null ? undefined : expected.storySections?.[source];
    return {
      heading: retained(heading, previous?.heading),
      bodyMarkdown: retained(bodies[index] ?? '', previous?.bodyMarkdown),
    };
  });
  const links = labels.map((label, index) => {
    const source = sourceIndex(linkSources[index]);
    const previous = source === null ? undefined : expected.links?.[source];
    return {
      label: retained(label, previous?.label),
      url: retained(urls[index] ?? '', previous?.url),
    };
  });
  return {
    expected,
    validExpected,
    sectionSources,
    linkSources,
    content: {
      descriptionMarkdown: retained(
        text(data, 'descriptionMarkdown'),
        expected.descriptionMarkdown,
      ),
      storySections: text(data, 'sectionsSet') === 'yes' ? sections : null,
      links: text(data, 'linksSet') === 'yes' ? links : null,
    },
  };
}
export function validateProjectStory(content: ProjectStoryContent): ProjectStoryError[] {
  const errors: ProjectStoryError[] = [];
  let bytes = 0;
  const check = (value: string, field: string, label: string, limit: number, required = false) => {
    const points = Array.from(value);
    bytes += new TextEncoder().encode(value).length;
    if (required && !value.trim()) errors.push({ field, message: `Enter ${label}.` });
    if (points.length > limit)
      errors.push({ field, message: `Keep ${label} to ${limit.toLocaleString('en')} characters.` });
    if (
      points.some(
        (point) =>
          point === '\0' ||
          (point.length === 1 && point.charCodeAt(0) >= 0xd800 && point.charCodeAt(0) <= 0xdfff),
      )
    )
      errors.push({ field, message: `Remove the unsupported character from ${label}.` });
  };
  check(content.descriptionMarkdown, 'description', 'the description', STORY_LIMITS.description);
  if ((content.storySections?.length ?? 0) > STORY_LIMITS.sections)
    errors.push({ field: 'sections', message: 'Keep at most 20 story sections.' });
  content.storySections?.forEach((section, index) => {
    check(
      section.heading,
      `heading-${index}`,
      `section ${index + 1}'s heading`,
      STORY_LIMITS.heading,
      true,
    );
    check(
      section.bodyMarkdown,
      `body-${index}`,
      `section ${index + 1}'s text`,
      STORY_LIMITS.body,
      true,
    );
  });
  if ((content.links?.length ?? 0) > STORY_LIMITS.links)
    errors.push({ field: 'links', message: 'Keep at most 20 related links.' });
  content.links?.forEach((link, index) => {
    check(link.label, `label-${index}`, `link ${index + 1}'s label`, STORY_LIMITS.label, true);
    check(link.url, `url-${index}`, `link ${index + 1}'s URL`, STORY_LIMITS.url, true);
    try {
      const url = new URL(link.url);
      if (
        !/^https?:\/\//i.test(link.url) ||
        !url.hostname ||
        (url.protocol !== 'https:' && url.protocol !== 'http:')
      )
        throw new Error();
    } catch {
      errors.push({
        field: `url-${index}`,
        message: `Use a full http:// or https:// URL for link ${index + 1}.`,
      });
    }
  });
  if (bytes > STORY_LIMITS.bytes)
    errors.push({
      field: 'description',
      message: 'The story and links are too large together. Shorten the content before saving.',
    });
  return errors;
}
export function projectStoryUncertain(data: FormData): ProjectStoryState {
  const { content, expected, sectionSources, linkSources } = readProjectStory(data);
  return {
    status: 'uncertain',
    content,
    expected,
    sectionSources,
    linkSources,
    message:
      text(data, 'intent') === 'reload'
        ? 'The saved story could not be loaded. Your entries are kept.'
        : 'The server did not confirm the save. Your entries are kept. Check the saved story in another tab before retrying.',
  };
}
export interface ProjectStoryDependencies {
  read(slug: string): Promise<ProjectCampaignContentView>;
  configure(view: ProjectCampaignContentView): Promise<boolean>;
  update(
    slug: string,
    input: { expected: ProjectStoryContent; content: ProjectStoryContent },
  ): Promise<ProjectCampaignContentView>;
  persist(): Promise<void>;
  revalidate(slug: string): void;
}
export async function saveProjectStory(
  data: FormData,
  dependencies: ProjectStoryDependencies,
): Promise<ProjectStoryState> {
  const draft = readProjectStory(data);
  const slug = text(data, 'slug');
  const rejected = (
    message: string,
    status: 'invalid' | 'rejected' = 'rejected',
    errors?: ProjectStoryError[],
  ): ProjectStoryState => ({
    status,
    content: draft.content,
    expected: draft.expected,
    sectionSources: draft.sectionSources,
    linkSources: draft.linkSources,
    message,
    ...(errors ? { errors } : {}),
  });
  try {
    const view = await dependencies.read(slug);
    if (view.project.visibility !== 'PUBLIC')
      return rejected('Story editing is available for public projects.');
    if (!(await dependencies.configure(view)))
      return rejected('You need project editing access to change this story.');
    if (text(data, 'intent') === 'reload') return { status: 'loaded', content: storyContent(view) };
    if (!draft.validExpected)
      return rejected(
        'The saved version could not be read. Reload the saved story before editing.',
      );
    const errors = validateProjectStory(draft.content);
    if (errors.length)
      return rejected('Check the highlighted fields. Your entries are kept.', 'invalid', errors);
    await dependencies.update(slug, { expected: draft.expected, content: draft.content });
    await dependencies.persist();
    dependencies.revalidate(slug);
    const saved = storyContent(await dependencies.read(slug));
    if (JSON.stringify(saved) !== JSON.stringify(draft.content))
      return rejected(
        'The story changed again before confirmation. Your entries are kept. Compare them with the saved story before reloading.',
      );
    return { status: 'saved', content: saved };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    if (isDomainError(error))
      return rejected(
        error.code === 'CONFLICT'
          ? 'This story changed after you opened it. Your entries are kept. Compare the saved story, then reload it before saving.'
          : error.message,
      );
    return projectStoryUncertain(data);
  }
}
