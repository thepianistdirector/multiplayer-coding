'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { NeedPage, ProjectNeedStatus, ProjectNeedView } from '@multiplayer/server';
import {
  callNeedAction,
  emptyNeedFields,
  fieldsForNeed,
  needKinds,
  needLabel,
  readNeedFields,
  type NeedAction,
  type NeedAttempt,
  type NeedFields,
  type NeedResult,
} from '../../lib/project-needs-form';
import { makeNonce } from '../../lib/conversation-form';
import { Seg } from './LocationBar';

function SavedNeed({ need }: { need: ProjectNeedView }) {
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <p className="text-[12px] text-[var(--text-muted)]">
        {needLabel(need.content.kind)} · {needLabel(need.status)} · Revision {need.revision}
      </p>
      <p className="mt-2 whitespace-pre-wrap">{need.content.summary}</p>
      {need.content.skills.length ? (
        <p className="mt-2 text-sm">Skills: {need.content.skills.join(', ')}</p>
      ) : null}
      {need.destinationAvailable && need.destinationUrl ? (
        <Link
          href={need.destinationUrl}
          className="mt-2 inline-block text-sm underline underline-offset-4"
        >
          Open {needLabel(need.content.destination.kind).toLowerCase()}
        </Link>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          Destination unavailable. Editors can still fill or close this need.
        </p>
      )}
    </div>
  );
}
function Notice({ result }: { result: NeedResult | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) ref.current?.focus();
  }, [result]);
  return result ? (
    <div
      ref={ref}
      tabIndex={-1}
      role={['saved', 'current'].includes(result.status) ? 'status' : 'alert'}
      className="my-4 rounded border border-[var(--border-default)] p-3 text-sm focus:outline focus:outline-2 focus:outline-[var(--accent-primary)]"
    >
      {result.message}
      {result.field ? (
        <a href={`#need-${result.field}`} className="ml-2 underline">
          Go to {result.field}
        </a>
      ) : null}
    </div>
  ) : null;
}
function NeedRow({
  need,
  slug,
  actorId,
  action,
  edit,
}: {
  need: ProjectNeedView;
  slug: string;
  actorId: string | null;
  action: NeedAction;
  edit?: (need: ProjectNeedView) => void;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<NeedAttempt | null>(null);
  const [result, setResult] = useState<NeedResult | null>(null);
  const [pending, setPending] = useState(false);
  const shown = result?.need && result.need.revision > need.revision ? result.need : need;
  const rowActor = useRef(actorId).current;
  async function send(frozen: NeedAttempt, check: boolean) {
    setPending(true);
    setAttempt(frozen);
    try {
      const next = await callNeedAction(action, frozen, check);
      setResult(next);
      if (next.status === 'saved') {
        setAttempt(null);
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <li
      className="min-w-0 rounded border border-[var(--border-default)] p-4"
      data-need-id={need.id}
    >
      <SavedNeed need={shown} />
      {edit && actorId ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="td-btn td-btn-sm" type="button" onClick={() => edit(shown)}>
            Edit
          </button>
          {(['OPEN', 'FILLED', 'CLOSED'] as const)
            .filter((status) => status !== shown.status)
            .map((status) => (
              <button
                key={status}
                className="td-btn td-btn-sm"
                type="button"
                disabled={pending || attempt !== null}
                onClick={() =>
                  void send(
                    {
                      kind: 'status',
                      actorId: rowActor!,
                      slug,
                      id: shown.id,
                      expectedRevision: shown.revision,
                      status,
                    },
                    false,
                  )
                }
              >
                {status === 'OPEN' ? 'Reopen' : status === 'FILLED' ? 'Fill' : 'Close'}
              </button>
            ))}
        </div>
      ) : null}
      <Notice result={result} />
      {attempt ? (
        <div className="flex flex-wrap gap-2">
          <button
            className="td-btn td-btn-sm"
            disabled={pending}
            onClick={() => void send(attempt, true)}
          >
            Check saved status
          </button>
          <button
            className="td-btn td-btn-sm"
            disabled={pending}
            onClick={() => void send(attempt, false)}
          >
            Retry original status change
          </button>
          {result?.need ? (
            <button
              className="td-btn td-btn-sm"
              disabled={pending}
              onClick={() => {
                setAttempt(null);
                router.refresh();
              }}
            >
              Use current saved status
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
function NeedEditor({
  slug,
  actorId,
  selected,
  selectionVersion,
  action,
}: {
  slug: string;
  actorId: string;
  selected: ProjectNeedView | null;
  selectionVersion: number;
  action: NeedAction;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Retain a creation identity across rejected retries, including a lost earlier save.
  const creationKey = useRef<string | null>(null);
  const initial = useRef(selected ? fieldsForNeed(selected, slug) : emptyNeedFields).current;
  const [base, setBase] = useState(selected);
  const [attempt, setAttempt] = useState<NeedAttempt | null>(null);
  const [result, setResult] = useState<NeedResult | null>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const comparison = result?.need ?? null;
  const [hydrated, setHydrated] = useState(false);
  const lastReplaced = useRef(initial);
  const previousSelection = useRef({ selected, selectionVersion });
  useEffect(() => {
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (
      !selected ||
      attempt ||
      pending ||
      (selected === previousSelection.current.selected &&
        selectionVersion === previousSelection.current.selectionVersion)
    )
      return;
    previousSelection.current = { selected, selectionVersion };
    setPending(true);
    void callNeedAction(
      action,
      {
        kind: 'update',
        actorId,
        slug,
        id: selected.id,
        expectedRevision: selected.revision,
        fields: fieldsForNeed(selected, slug),
      },
      true,
    )
      .then((next) => {
        if (next.need && form.current) {
          const entries = readNeedFields(new FormData(form.current));
          const pristine = (Object.keys(entries) as (keyof NeedFields)[]).every(
            (key) => entries[key] === lastReplaced.current[key],
          );
          if (pristine) {
            replace(fieldsForNeed(next.need, slug));
            setBase(next.need);
          }
          setResult({
            ...next,
            message: pristine
              ? 'Current saved need loaded for editing.'
              : 'Current saved need loaded. Your entries are kept; adopt its revision or replace entries with saved.',
          });
        } else setResult(next);
      })
      .finally(() => setPending(false));
  }, [selected, selectionVersion, attempt, pending, action, actorId, slug]);
  // Uncontrolled native inputs intentionally retain text entered before hydration.
  // Explicit selection may load a pristine editor; dirty entries are never overwritten.
  function replace(fields: NeedFields) {
    if (!form.current) return;
    lastReplaced.current = fields;
    for (const [name, value] of Object.entries(fields)) {
      const input = form.current.elements.namedItem(name);
      if (
        input instanceof HTMLInputElement ||
        input instanceof HTMLSelectElement ||
        input instanceof HTMLTextAreaElement
      )
        input.value = value;
    }
  }
  async function send(frozen: NeedAttempt, check: boolean) {
    setPending(true);
    setAttempt(frozen);
    try {
      const next = await callNeedAction(action, frozen, check);
      setResult(next);
      if (next.status === 'saved' && next.need) {
        if (frozen.kind !== 'status') lastReplaced.current = frozen.fields;
        if (frozen.kind === 'create') creationKey.current = null;
        setBase(next.need);
        setAttempt(null);
        router.refresh();
      } else if (next.status === 'invalid' || next.status === 'rejected') setAttempt(null);
    } finally {
      setPending(false);
    }
  }
  return (
    <section
      aria-labelledby="need-editor-title"
      className="my-6 min-w-0 rounded border border-[var(--border-default)] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="need-editor-title" className="scroll-mt-20 text-lg font-semibold">
          {base ? 'Edit need' : 'Publish a need'}
        </h2>
        <button
          type="button"
          className="td-btn td-btn-sm"
          disabled={pending || attempt !== null}
          onClick={() => {
            if (base || result?.need) creationKey.current = null;
            replace(emptyNeedFields);
            setBase(null);
            setResult(null);
            form.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
          }}
        >
          Start a new need
        </button>
      </div>
      <p className="mt-2 text-sm text-[var(--text-muted)]">
        {base
          ? `Editing saved revision ${base.revision}. Status stays ${needLabel(base.status).toLowerCase()}.`
          : 'Explain a specific contribution people can make. Publishing a need does not change project visibility.'}
      </p>
      <form
        ref={form}
        className="mt-5 grid min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || attempt) return;
          const fields = readNeedFields(new FormData(event.currentTarget));
          void send(
            base
              ? {
                  kind: 'update',
                  actorId,
                  slug,
                  id: base.id,
                  expectedRevision: base.revision,
                  fields,
                }
              : {
                  kind: 'create',
                  actorId,
                  slug,
                  requestKey: (creationKey.current ??= makeNonce()),
                  fields,
                },
            false,
          );
        }}
      >
        <div className="grid gap-2 text-sm">
          <label htmlFor="need-kind">Kind</label>
          <select id="need-kind" name="kind" defaultValue={initial.kind} className="td-input">
            {needKinds.map((kind) => (
              <option key={kind} value={kind}>
                {needLabel(kind)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2 text-sm">
          <label htmlFor="need-summary">Summary</label>
          <textarea
            id="need-summary"
            name="summary"
            rows={3}
            defaultValue={initial.summary}
            className="td-input"
            aria-describedby="need-summary-help"
          />
        </div>
        <p id="need-summary-help" className="-mt-3 text-[12px] text-[var(--text-muted)]">
          1–500 characters. Describe the work and its purpose.
        </p>
        <div className="grid gap-2 text-sm">
          <label htmlFor="need-skills">Skills</label>
          <textarea
            id="need-skills"
            name="skills"
            rows={3}
            defaultValue={initial.skills}
            className="td-input"
            placeholder={'TypeScript\ntechnical writing'}
            aria-describedby="need-skills-help"
          />
        </div>
        <p id="need-skills-help" className="-mt-3 text-[12px] text-[var(--text-muted)]">
          Optional. One skill per line. Up to 12 skills, 60 characters each.
        </p>
        <div className="grid gap-2 text-sm">
          <label htmlFor="need-destination">Destination link</label>
          <input
            id="need-destination"
            name="destination"
            defaultValue={initial.destination}
            className="td-input"
            placeholder="Leave empty to link to this project"
            aria-describedby="need-destination-help"
          />
        </div>
        <p id="need-destination-help" className="-mt-3 text-[12px] text-[var(--text-muted)]">
          Paste this project’s quest, proposal or conversation link. Leave empty for the project
          itself.
        </p>
        <button
          className="td-btn td-btn-primary justify-self-start"
          type="submit"
          disabled={!hydrated || pending || attempt !== null}
        >
          {pending ? 'Working…' : base ? 'Save changes' : 'Publish need'}
        </button>
      </form>
      <Notice result={result} />
      {attempt ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="td-btn"
            disabled={pending}
            onClick={() => void send(attempt, true)}
          >
            Check saved state
          </button>
          <button
            type="button"
            className="td-btn"
            disabled={pending}
            onClick={() => void send(attempt, false)}
          >
            Retry original attempt
          </button>
        </div>
      ) : null}
      {comparison ? (
        <section
          aria-label="Saved version comparison"
          className="mt-5 border-t border-[var(--border-default)] pt-4"
        >
          <h3 className="mb-3 text-sm font-semibold">Saved version</h3>
          <SavedNeed need={comparison} />
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="td-btn td-btn-sm"
              disabled={pending}
              onClick={() => {
                creationKey.current = null;
                setBase(comparison);
                setAttempt(null);
                setResult({
                  status: 'current',
                  message:
                    'Saved revision adopted. Your entries are kept; Save changes submits them explicitly.',
                  need: comparison,
                });
              }}
            >
              Adopt saved revision
            </button>
            <button
              className="td-btn td-btn-sm"
              disabled={pending}
              onClick={() => {
                replace(fieldsForNeed(comparison, slug));
                creationKey.current = null;
                setBase(comparison);
                setAttempt(null);
                setResult({
                  status: 'current',
                  message: 'Entries replaced with the saved version.',
                  need: comparison,
                });
              }}
            >
              Replace entries with saved
            </button>
          </div>
        </section>
      ) : null}
    </section>
  );
}
export function ProjectNeeds({
  slug,
  actorId,
  canEdit,
  page,
  selected,
  status,
  after = '',
  action,
}: {
  slug: string;
  actorId: string | null;
  canEdit: boolean;
  page: NeedPage<ProjectNeedView>;
  selected: ProjectNeedView | null;
  status: ProjectNeedStatus | 'ALL';
  after?: string;
  action: NeedAction;
}) {
  const [chosen, setChosen] = useState(selected);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const editorActor = useRef(canEdit ? actorId : null).current;
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [after, status]);
  const routeSelectionId = useRef(selected?.id);
  useEffect(() => {
    if (selected?.id !== routeSelectionId.current) {
      routeSelectionId.current = selected?.id;
      setChosen(selected);
    }
  }, [selected]);
  const route = `/p/${slug}/needs`;
  return (
    <div className="min-w-0">
      {actorId && !canEdit ? (
        <p className="my-4 text-sm">
          Project editing access is unavailable; entries in an already-open editor are kept.
        </p>
      ) : null}
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">
          {status === 'ALL' ? 'Saved needs' : `${needLabel(status)} needs`}
        </h2>
        <div className="flex flex-wrap gap-2">
          {canEdit && editorActor ? (
            <a href="#need-editor-title" className="td-btn td-btn-sm">
              Publish a need
            </a>
          ) : null}
          <Link href={route} className="td-btn td-btn-sm">
            Refresh list
          </Link>
        </div>
      </div>
      {canEdit ? (
        <div className="mb-5">
          <Seg
            label="Need status"
            items={(['OPEN', 'FILLED', 'CLOSED', 'ALL'] as const).map((item) => ({
              label: needLabel(item),
              href: `${route}?status=${item.toLowerCase()}`,
              current: status === item,
            }))}
          />
        </div>
      ) : null}
      {page.items.length ? (
        <ul className="grid min-w-0 gap-4">
          {page.items.map((need) => (
            <NeedRow
              key={need.id}
              need={need}
              slug={slug}
              actorId={actorId}
              action={action}
              {...(canEdit
                ? {
                    edit: (value: ProjectNeedView) => {
                      setChosen(value);
                      setSelectionVersion((version) => version + 1);
                      document
                        .getElementById('need-editor-title')
                        ?.scrollIntoView({ block: 'start' });
                    },
                  }
                : {})}
            />
          ))}
        </ul>
      ) : (
        <p className="py-6 text-sm text-[var(--text-muted)]">
          No {status === 'ALL' ? 'saved' : status.toLowerCase()} needs.
        </p>
      )}
      {page.nextCursor ? (
        <Link
          className="td-btn mt-5"
          href={`${route}?status=${status.toLowerCase()}&after=${encodeURIComponent(page.nextCursor)}`}
        >
          Next needs
        </Link>
      ) : null}
      {editorActor ? (
        <NeedEditor
          slug={slug}
          actorId={editorActor}
          selected={chosen}
          selectionVersion={selectionVersion}
          action={action}
        />
      ) : null}
    </div>
  );
}
