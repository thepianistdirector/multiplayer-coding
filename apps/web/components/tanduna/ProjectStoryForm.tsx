'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import type { ProjectMedia } from '../../lib/project-media-form';
import {
  projectStoryUncertain,
  STORY_LIMITS,
  type ProjectStoryAction,
  type ProjectStoryContent,
  type ProjectStoryState,
} from '../../lib/project-story-form';
import { StoryImagePicker, appendMarkdownBlock } from './StoryImagePicker';

type Section = NonNullable<ProjectStoryContent['storySections']>[number] & {
  key: string;
  source: string;
};
type RelatedLink = NonNullable<ProjectStoryContent['links']>[number] & {
  key: string;
  source: string;
};
const sectionsOf = (
  content: ProjectStoryContent,
  expected = content,
  sources?: string[],
): Section[] | null =>
  content.storySections?.map((row, index) => ({
    ...row,
    key: `section-${index}`,
    source:
      sources?.[index] ??
      String(
        expected.storySections?.findIndex(
          (saved) => saved.heading === row.heading && saved.bodyMarkdown === row.bodyMarkdown,
        ) ?? -1,
      ),
  })) ?? null;
const linksOf = (
  content: ProjectStoryContent,
  expected = content,
  sources?: string[],
): RelatedLink[] | null =>
  content.links?.map((row, index) => ({
    ...row,
    key: `link-${index}`,
    source:
      sources?.[index] ??
      String(
        expected.links?.findIndex((saved) => saved.label === row.label && saved.url === row.url) ??
          -1,
      ),
  })) ?? null;

export function ProjectStoryForm({
  slug,
  initialContent,
  action,
  images = [],
}: {
  slug: string;
  initialContent: ProjectStoryContent;
  action: ProjectStoryAction;
  /** The project's saved images, offered for placement in the story text. Placement never uploads or removes one. */
  images?: ProjectMedia[];
}) {
  const imagesHref = `/projects/${slug}/settings/images`;
  const guarded = useMemo(
    () => guardFormAction(action, (_error, data) => projectStoryUncertain(data)),
    [action],
  );
  // Keep the server action attached for ordinary native submissions. Hydrated
  // submissions add transport recovery without replacing its native form metadata.
  const [nativeState, formAction] = useActionState<ProjectStoryState, FormData>(action, {
    status: 'idle',
  });
  const [clientState, setClientState] = useState<ProjectStoryState | null>(null);
  const state = clientState ?? nativeState;
  const [responseNumber, setResponseNumber] = useState(0);
  const [pending, startTransition] = useTransition();
  const initial = state.status === 'idle' ? initialContent : state.content;
  const original =
    state.status === 'invalid' || state.status === 'rejected' || state.status === 'uncertain'
      ? state.expected
      : initial;
  const [expected, setExpected] = useState(original);
  const [description, setDescription] = useState(initial.descriptionMarkdown);
  const [sections, setSections] = useState(() =>
    sectionsOf(initial, original, 'sectionSources' in state ? state.sectionSources : undefined),
  );
  const [links, setLinks] = useState(() =>
    linksOf(initial, original, 'linkSources' in state ? state.linkSources : undefined),
  );
  const formId = usePrehydrationDraft(({ data }) => {
    setDescription(String(data.get('descriptionMarkdown') ?? initial.descriptionMarkdown));
    setSections((current) => current?.map((row, index) => ({ ...row, heading: String(data.getAll('sectionHeading')[index] ?? row.heading), bodyMarkdown: String(data.getAll('sectionBody')[index] ?? row.bodyMarkdown) })) ?? null);
    setLinks((current) => current?.map((row, index) => ({ ...row, label: String(data.getAll('linkLabel')[index] ?? row.label), url: String(data.getAll('linkUrl')[index] ?? row.url) })) ?? null);
  });
  const [intent, setIntent] = useState<'save' | 'reload'>('save');
  const nextKey = useRef(100);
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === 'saved' || state.status === 'loaded') {
      setExpected(state.content);
      setDescription(state.content.descriptionMarkdown);
      setSections(sectionsOf(state.content));
      setLinks(linksOf(state.content));
    }
    if (state.status !== 'idle') notice.current?.focus();
  }, [state]);
  const errors = state.status === 'invalid' ? (state.errors ?? []) : [];
  const errorFor = (field: string) => errors.find((error) => error.field === field)?.message;
  const feedback = (field: string) =>
    errorFor(field) ? (
      <p id={`story-${field}-error`} className="td-error">
        {errorFor(field)}
      </p>
    ) : null;
  const fieldProps = (field: string) => ({
    id: `story-${field}`,
    className: 'td-input w-full',
    'aria-invalid': errorFor(field) ? (true as const) : undefined,
    'aria-describedby': errorFor(field) ? `story-${field}-error` : undefined,
  });
  const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
  const moveSection = (index: number, offset: number) => {
    const target = index + offset;
    setSections((current) => {
      if (!current || target < 0 || target >= current.length) return current;
      const moved = [...current];
      [moved[index], moved[target]] = [moved[target]!, moved[index]!];
      return moved;
    });
    focus(`story-heading-${target}`);
  };
  // Same predicate the public page uses: a section counts once it has any heading or body text.
  // With such sections the public story shows them instead of the description, and the hero and
  // excerpts take only the first plain paragraph, so an image placed in the description would not
  // appear. The description picker is offered only while no section is visible.
  const hasVisibleSections =
    sections?.some(
      (section) => section.heading.trim().length > 0 || section.bodyMarkdown.trim().length > 0,
    ) ?? false;
  return (
    <form
      id={formId}
      key={responseNumber}
      action={formAction}
      noValidate
      aria-busy={pending || undefined}
      className="td-form mt-6"
      onSubmit={(event) => {
        event.preventDefault();
        const requestedIntent =
          (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'reload'
            ? 'reload'
            : 'save';
        const data = new FormData(event.currentTarget);
        data.set('intent', requestedIntent);
        setIntent(requestedIntent);
        startTransition(async () => {
          setClientState(await guarded(state, data));
          setResponseNumber((value) => value + 1);
        });
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="expected" value={JSON.stringify(expected)} />
      <input type="hidden" name="sectionsSet" value={sections === null ? 'no' : 'yes'} />
      <input type="hidden" name="linksSet" value={links === null ? 'no' : 'yes'} />
      {state.status !== 'idle' ? (
        <div
          ref={notice}
          tabIndex={-1}
          role={state.status === 'saved' || state.status === 'loaded' ? 'status' : 'alert'}
          className="td-notice mb-5 outline-none"
        >
          <p>
            {state.status === 'saved'
              ? 'Story saved.'
              : state.status === 'loaded'
                ? 'Saved story loaded.'
                : 'message' in state
                  ? state.message
                  : ''}
          </p>
          {errors.length ? (
            <ul>
              {errors.map((error) => (
                <li key={`${error.field}:${error.message}`}>
                  <a className="td-link" href={`#story-${error.field}`}>
                    {error.message}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <a className="td-link" href={`/projects/${slug}`} target="_blank" rel="noreferrer">
            View saved public page in another tab
          </a>
        </div>
      ) : null}
      <fieldset disabled={pending} className="grid min-w-0 gap-7">
        <legend className="sr-only">Public project story</legend>
        <div className="grid gap-2">
          <label className="td-legend" htmlFor="story-description">
            Description
          </label>
          <p className="td-hint">
            The opening paragraph introduces the project. Without story sections, this is also the
            full story.
          </p>
          <textarea
            {...fieldProps('description')}
            name="descriptionMarkdown"
            rows={7}
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
          {feedback('description')}
          {hasVisibleSections ? (
            <p className="td-hint">
              With story sections, the description only introduces the story on the public page.
              Place images in a section below.
            </p>
          ) : (
            <StoryImagePicker
              images={images}
              imagesHref={imagesHref}
              onInsert={(markdown) => {
                setDescription((current) => appendMarkdownBlock(current, markdown));
                focus('story-description');
              }}
            />
          )}
        </div>
        <fieldset id="story-sections" tabIndex={-1} className="grid min-w-0 gap-4">
          <legend className="td-legend">Story sections</legend>
          <p className="td-hint">
            Add sections to replace the full story while keeping the description above as its
            introduction. Markdown and section order are preserved.
          </p>
          {sections?.map((section, index) => (
            <div
              key={section.key}
              className="grid min-w-0 gap-3 rounded-lg border border-[var(--border-subtle)] p-4"
            >
              <input type="hidden" name="sectionSource" value={section.source} />
              <div className="grid gap-2">
                <label htmlFor={`story-heading-${index}`} className="td-label">
                  Section {index + 1} heading
                </label>
                <textarea
                  rows={1}
                  {...fieldProps(`heading-${index}`)}
                  name="sectionHeading"
                  value={section.heading}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setSections(
                      (current) =>
                        current?.map((row) =>
                          row.key === section.key ? { ...row, heading: value } : row,
                        ) ?? null,
                    );
                  }}
                />
                {feedback(`heading-${index}`)}
              </div>
              <div className="grid gap-2">
                <label htmlFor={`story-body-${index}`} className="td-label">
                  Section {index + 1} text
                </label>
                <textarea
                  {...fieldProps(`body-${index}`)}
                  name="sectionBody"
                  rows={6}
                  value={section.bodyMarkdown}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setSections(
                      (current) =>
                        current?.map((row) =>
                          row.key === section.key ? { ...row, bodyMarkdown: value } : row,
                        ) ?? null,
                    );
                  }}
                />
                {feedback(`body-${index}`)}
                <StoryImagePicker
                  images={images}
                  imagesHref={imagesHref}
                  onInsert={(markdown) => {
                    // Append to this exact section by key; heading, key and source stay as they are.
                    setSections(
                      (current) =>
                        current?.map((row) =>
                          row.key === section.key
                            ? { ...row, bodyMarkdown: appendMarkdownBlock(row.bodyMarkdown, markdown) }
                            : row,
                        ) ?? null,
                    );
                    focus(`story-body-${index}`);
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="td-btn td-btn-sm !min-h-[44px]"
                  disabled={index === 0}
                  aria-label={`Move section ${index + 1} up`}
                  onClick={() => moveSection(index, -1)}
                >
                  Move up
                </button>
                <button
                  type="button"
                  className="td-btn td-btn-sm !min-h-[44px]"
                  disabled={index === sections.length - 1}
                  aria-label={`Move section ${index + 1} down`}
                  onClick={() => moveSection(index, 1)}
                >
                  Move down
                </button>
                <button
                  type="button"
                  className="td-btn td-btn-sm !min-h-[44px]"
                  aria-label={`Remove section ${index + 1}`}
                  onClick={() => {
                    setSections(
                      (current) => current?.filter((row) => row.key !== section.key) ?? null,
                    );
                    focus('story-add-section');
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {feedback('sections')}
          {!sections?.length ? <p className="td-hint">The description is the full story.</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              id="story-add-section"
              type="button"
              className="td-btn td-btn-sm !min-h-[44px]"
              disabled={(sections?.length ?? 0) >= STORY_LIMITS.sections}
              onClick={() => {
                const index = sections?.length ?? 0;
                const key = `added-${nextKey.current++}`;
                setSections((current) => [
                  ...(current ?? []),
                  { key, source: '-1', heading: '', bodyMarkdown: '' },
                ]);
                focus(`story-heading-${index}`);
              }}
            >
              Add section
            </button>
            {sections !== null ? (
              <button
                type="button"
                className="td-btn td-btn-ghost !min-h-[44px]"
                onClick={() => {
                  setSections(null);
                  focus('story-description');
                }}
              >
                Use description as full story
              </button>
            ) : null}
          </div>
        </fieldset>
        <fieldset id="story-links" tabIndex={-1} className="grid min-w-0 gap-4">
          <legend className="td-legend">Related links</legend>
          <p className="td-hint">Website, documentation or other project resources.</p>
          {links?.map((link, index) => (
            <div
              key={link.key}
              className="grid min-w-0 gap-3 rounded-lg border border-[var(--border-subtle)] p-4"
            >
              <input type="hidden" name="linkSource" value={link.source} />
              <div className="grid gap-2">
                <label htmlFor={`story-label-${index}`} className="td-label">
                  Link {index + 1} label
                </label>
                <textarea
                  rows={1}
                  {...fieldProps(`label-${index}`)}
                  name="linkLabel"
                  value={link.label}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLinks(
                      (current) =>
                        current?.map((row) =>
                          row.key === link.key ? { ...row, label: value } : row,
                        ) ?? null,
                    );
                  }}
                />
                {feedback(`label-${index}`)}
              </div>
              <div className="grid gap-2">
                <label htmlFor={`story-url-${index}`} className="td-label">
                  Link {index + 1} URL
                </label>
                <textarea
                  rows={1}
                  {...fieldProps(`url-${index}`)}
                  name="linkUrl"
                  inputMode="url"
                  value={link.url}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setLinks(
                      (current) =>
                        current?.map((row) =>
                          row.key === link.key ? { ...row, url: value } : row,
                        ) ?? null,
                    );
                  }}
                />
                {feedback(`url-${index}`)}
              </div>
              <button
                type="button"
                className="td-btn td-btn-sm !min-h-[44px] justify-self-start"
                aria-label={`Remove link ${index + 1}`}
                onClick={() => {
                  setLinks((current) => current?.filter((row) => row.key !== link.key) ?? null);
                  focus('story-add-link');
                }}
              >
                Remove
              </button>
            </div>
          ))}
          {feedback('links')}
          <button
            id="story-add-link"
            type="button"
            className="td-btn td-btn-sm !min-h-[44px] justify-self-start"
            disabled={(links?.length ?? 0) >= STORY_LIMITS.links}
            onClick={() => {
              const index = links?.length ?? 0;
              const key = `added-${nextKey.current++}`;
              setLinks((current) => [
                ...(current ?? []),
                { key, source: '-1', label: '', url: '' },
              ]);
              focus(`story-label-${index}`);
            }}
          >
            Add related link
          </button>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            name="intent"
            value="save"
            className="td-btn td-btn-primary !min-h-[44px]"
          >
            {pending && intent === 'save' ? 'Saving…' : 'Save story'}
          </button>
          <Link className="td-btn td-btn-ghost !min-h-[44px]" href={`/projects/${slug}/settings`}>
            Cancel
          </Link>
        </div>
        <div className="grid gap-2 border-t border-[var(--border-subtle)] pt-5">
          <p className="td-hint">To start again from the saved story, replace the entries above.</p>
          <button
            type="submit"
            name="intent"
            value="reload"
            className="td-btn td-btn-ghost !min-h-[44px] justify-self-start"
          >
            {pending && intent === 'reload' ? 'Loading…' : 'Replace entries with saved story'}
          </button>
        </div>
      </fieldset>
      <span className="sr-only" role="status">
        {pending ? (intent === 'reload' ? 'Loading saved story…' : 'Saving story…') : ''}
      </span>
    </form>
  );
}
