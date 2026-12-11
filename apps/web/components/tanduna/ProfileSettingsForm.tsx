'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useFormStatus } from 'react-dom';
import { guardFormAction, isFrameworkControlError } from '../../lib/conversation-form';
import {
  BIO_INTENT_FIELD,
  PROFILE_RELOAD_FAILED,
  addId,
  controlId,
  diffProfile,
  fieldId,
  mergeReloadedProfile,
  moveRow,
  newLinkRow,
  newSkillRow,
  removeRow,
  retainStoredBio,
  transportRejection,
  updateRow,
  validateProfileForm,
  type ProfileActionState,
  type ProfileFieldError,
  type ProfileFormValues,
  type ProfileLimits,
  type ProfileReadState,
  type ProfileRejection,
} from '../../lib/profile-form';

type SaveAction = (state: ProfileActionState, formData: FormData) => Promise<ProfileActionState>;
type ReadAction = () => Promise<ProfileReadState>;
type ClientState = ProfileActionState & { responseNumber: number };
type Notice = { tone: 'success' | 'accent' | 'danger'; title: string; body?: string; confirmation?: true };

const STATUS_ID = 'profile-status';
const ALERT_ID = 'profile-alert';

const REJECTION_TITLE: Record<ProfileRejection, string> = {
  conflict: 'Conflict',
  invalid: 'Invalid',
  forbidden: 'Denied',
  unconfirmed: 'Unconfirmed',
};

/**
 * Profile settings on the `updateProfile` contract.
 *
 * Two copies of the values live here: `baseline`, the saved profile as loaded or
 * last confirmed, and `draft`, what the person typed. A save sends both; the action
 * patches exactly the dirty fields with their baseline values as `expected`. Only a
 * `saved` answer, carrying the persisted projection, replaces the baseline. Every
 * other answer keeps the draft, its row order and ids, and moves focus to the alert.
 *
 * After a conflict or an unconfirmed call, Reload reads the saved profile and
 * compares: edited fields that already match were saved; the rest stay as typed
 * over the fresh baseline, and the person decides whether to Save again. While a
 * save or reload is in flight the fields, Save and Reload are disabled so nothing
 * typed is lost and a reload cannot race a save; the previous answer is hidden
 * until the new one arrives.
 */
export function ProfileSettingsForm({
  action,
  reload,
  initial,
  limits,
}: {
  action: SaveAction;
  reload: ReadAction;
  initial: ProfileFormValues;
  limits: ProfileLimits;
}) {
  const [baseline, setBaseline] = useState<ProfileFormValues>(initial);
  const [draft, setDraft] = useState<ProfileFormValues>(initial);
  const formId = usePrehydrationDraft(({ data, controls }) => setDraft((current) => ({
    ...current,
    displayName: String(data.get('displayName') ?? current.displayName),
    bio: data.has('bio') ? retainStoredBio(String(data.get('bio')), baseline.bio) : current.bio,
    skills: current.skills.map((row) => ({ ...row, name: controls.get(controlId('skill', row.id, 'name')) ?? row.name })),
    links: current.links.map((row) => ({ ...row, label: controls.get(controlId('link', row.id, 'label')) ?? row.label, url: controls.get(controlId('link', row.id, 'url')) ?? row.url })),
  })));
  const [clientErrors, setClientErrors] = useState<ProfileFieldError[] | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [resolvedResponse, setResolvedResponse] = useState(0);
  const [reloading, startReload] = useTransition();

  const guarded = useMemo(() => guardFormAction<ProfileActionState>(action, () => transportRejection()), [action]);
  const numbered = useMemo(
    () =>
      async (previous: ClientState, formData: FormData): Promise<ClientState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  // `saving` is the action's own pending flag: true from submit until its answer lands.
  const [state, formAction, saving] = useActionState<ClientState, FormData>(numbered, {
    status: 'idle',
    responseNumber: 0,
  });

  const handledResponse = useRef(0);
  const focusQueue = useRef<string[] | null>(null);
  const requestFocus = (ids: string[]) => {
    focusQueue.current = ids;
  };

  // The first enabled control in the queue takes focus after the render that moved or removed a row.
  useEffect(() => {
    const ids = focusQueue.current;
    if (!ids) return;
    focusQueue.current = null;
    for (const id of ids) {
      const node = document.getElementById(id);
      if (node instanceof HTMLElement && !(node as HTMLButtonElement).disabled) {
        node.focus();
        return;
      }
    }
  });

  // One handling per action response: adopt a confirmed save, otherwise keep the draft and speak.
  useEffect(() => {
    if (state.responseNumber === 0 || handledResponse.current === state.responseNumber) return;
    handledResponse.current = state.responseNumber;
    setClientErrors(null);
    setNotice(null);
    if (state.status === 'saved') {
      setBaseline(state.profile);
      setDraft(state.profile);
    }
    // The regions already hold this response's content in this commit, so focus moves directly;
    // a queued focus could be skipped when no other state changes and nothing re-renders.
    document.getElementById(state.status === 'saved' || state.status === 'unchanged' ? STATUS_ID : ALERT_ID)?.focus();
  }, [state]);

  const busy = saving || reloading;
  // A previous answer is closed by Reload or superseded while a new save runs; it must not offer a stale Reload.
  const { dirty: dirtyNow } = diffProfile(baseline, draft);
  const confirmed = dirtyNow.length === 0;
  // Explicit write intent for the bio: present exactly while the draft bio differs from the
  // baseline in client state (a typed edit, or a draft kept through Reload). It follows state:
  // a confirmed save or a reload that adopts the fresh bio clears it; an unconfirmed answer keeps it.
  const bioIntent = dirtyNow.includes('bio');
  const responseOpen = state.responseNumber !== resolvedResponse && !saving;
  const errors = clientErrors ?? (responseOpen && state.status === 'invalid' ? state.errors : []);
  const rejected = clientErrors === null && responseOpen && state.status === 'rejected' ? state : null;
  const errorFor = (target: string): string | undefined => errors.find((error) => error.target === target)?.message;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    // Only what changed is checked, as the server checks only what the patch writes; an
    // untouched legacy name or bio outside today's limits is neither reported nor sent.
    const { dirty } = diffProfile(baseline, draft);
    if (dirty.length === 0) {
      event.preventDefault();
      setClientErrors(null);
      setNotice({ tone: 'accent', title: 'Unchanged', confirmation: true });
      requestFocus([STATUS_ID]);
      return;
    }
    const problems = validateProfileForm(draft, limits, dirty);
    if (problems.length > 0) {
      event.preventDefault();
      setClientErrors(problems);
      setNotice(null);
      requestFocus([ALERT_ID]);
      return;
    }
    // The request goes out: clear what was said about the previous attempt.
    setClientErrors(null);
    setNotice(null);
  };

  const onReload = () => {
    if (busy) return;
    startReload(async () => {
      let result: ProfileReadState;
      try {
        result = await reload();
      } catch (error) {
        if (isFrameworkControlError(error)) throw error;
        result = { status: 'failed', message: PROFILE_RELOAD_FAILED };
      }
      startTransition(() => {
        if (result.status === 'failed') {
          setNotice({ tone: 'danger', title: 'Failed', body: result.message });
          requestFocus([ALERT_ID]);
          return;
        }
        const merged = mergeReloadedProfile(baseline, draft, result.profile);
        setBaseline(merged.baseline);
        setDraft(merged.draft);
        setClientErrors(null);
        setResolvedResponse(state.responseNumber);
        setNotice(
          merged.persisted
            ? { tone: 'success', title: 'Saved', confirmation: true }
            : merged.kept.length > 0
              ? { tone: 'accent', title: 'Reloaded', body: 'Your edits are kept. Review them, then Save.' }
              : { tone: 'accent', title: 'Reloaded' },
        );
        requestFocus([STATUS_ID]);
      });
    });
  };

  /* Rows: every change keeps ids; focus follows the control that was pressed. */

  const setSkillName = (id: string, name: string) =>
    setDraft((current) => ({ ...current, skills: updateRow(current.skills, id, { name }) }));
  const moveSkill = (id: string, delta: -1 | 1) => {
    setDraft((current) => ({ ...current, skills: moveRow(current.skills, id, delta) }));
    const pressed = delta < 0 ? 'up' : 'down';
    const other = delta < 0 ? 'down' : 'up';
    requestFocus([controlId('skill', id, pressed), controlId('skill', id, other), controlId('skill', id, 'name')]);
  };
  const removeSkill = (id: string) => {
    const index = draft.skills.findIndex((row) => row.id === id);
    const neighbour = draft.skills[index + 1] ?? (index > 0 ? draft.skills[index - 1] : undefined);
    setDraft((current) => ({ ...current, skills: removeRow(current.skills, id) }));
    requestFocus([...(neighbour ? [controlId('skill', neighbour.id, 'remove')] : []), addId('skills')]);
  };
  const addSkill = () => {
    const row = newSkillRow();
    setDraft((current) => ({ ...current, skills: [...current.skills, row] }));
    requestFocus([controlId('skill', row.id, 'name')]);
  };

  const setLinkPart = (id: string, part: 'label' | 'url', value: string) =>
    setDraft((current) => ({
      ...current,
      links: updateRow(current.links, id, part === 'label' ? { label: value } : { url: value }),
    }));
  const moveLink = (id: string, delta: -1 | 1) => {
    setDraft((current) => ({ ...current, links: moveRow(current.links, id, delta) }));
    const pressed = delta < 0 ? 'up' : 'down';
    const other = delta < 0 ? 'down' : 'up';
    requestFocus([controlId('link', id, pressed), controlId('link', id, other), controlId('link', id, 'label')]);
  };
  const removeLink = (id: string) => {
    const index = draft.links.findIndex((row) => row.id === id);
    const neighbour = draft.links[index + 1] ?? (index > 0 ? draft.links[index - 1] : undefined);
    setDraft((current) => ({ ...current, links: removeRow(current.links, id) }));
    requestFocus([...(neighbour ? [controlId('link', neighbour.id, 'remove')] : []), addId('links')]);
  };
  const addLink = () => {
    const row = newLinkRow();
    setDraft((current) => ({ ...current, links: [...current.links, row] }));
    requestFocus([controlId('link', row.id, 'label')]);
  };

  const nameError = errorFor(fieldId('displayName'));
  const bioError = errorFor(fieldId('bio'));
  const skillsError = errorFor(addId('skills'));
  const linksError = errorFor(addId('links'));

  return (
    <form id={formId} action={formAction} onSubmit={onSubmit} noValidate className="td-form mt-6">
      <input type="hidden" name="baseline" value={JSON.stringify(baseline)} />
      <input type="hidden" name="skills" value={JSON.stringify(draft.skills)} />
      <input type="hidden" name="links" value={JSON.stringify(draft.links)} />
      {bioIntent ? <input type="hidden" name={BIO_INTENT_FIELD} value="1" /> : null}

      <div id={ALERT_ID} role="alert" tabIndex={-1} className="outline-none empty:hidden">
        {errors.length > 0 ? (
          <div className="td-notice" data-tone="danger">
            <p className="font-medium text-[var(--text-primary)]">Invalid</p>
            <ul className="m-0 grid gap-1 pl-4">
              {errors.map((error) => (
                <li key={`${error.target}:${error.message}`}>
                  <a href={`#${error.target}`}>{error.message}</a>
                </li>
              ))}
            </ul>
          </div>
        ) : rejected ? (
          <div className="td-notice" data-tone="danger">
            {/* A failed reload speaks in place of the rejection it was answering; Reload stays offered. */}
            {notice && notice.tone === 'danger' ? (
              <>
                <p className="font-medium text-[var(--text-primary)]">{notice.title}</p>
                {notice.body ? <p>{notice.body}</p> : null}
              </>
            ) : (
              <>
                <p className="font-medium text-[var(--text-primary)]">{REJECTION_TITLE[rejected.reason]}</p>
                <p>{rejected.message}</p>
              </>
            )}
            {rejected.reason === 'conflict' || rejected.reason === 'unconfirmed' ? (
              <div className="td-form-actions mt-1">
                <button type="button" className="td-btn td-btn-sm" disabled={busy} onClick={onReload}>
                  {reloading ? 'Reloading…' : 'Reload'}
                </button>
              </div>
            ) : null}
          </div>
        ) : notice && notice.tone === 'danger' ? (
          <NoticeBlock notice={notice} />
        ) : null}
      </div>

      <div id={STATUS_ID} role="status" tabIndex={-1} className="outline-none empty:hidden">
        {clientErrors === null && responseOpen && confirmed && state.status === 'saved' ? (
          <div className="td-notice" data-tone="success">
            <p className="font-medium text-[var(--text-primary)]">Saved</p>
          </div>
        ) : clientErrors === null && responseOpen && confirmed && state.status === 'unchanged' ? (
          <div className="td-notice" data-tone="accent">
            <p className="font-medium text-[var(--text-primary)]">Unchanged</p>
          </div>
        ) : notice && notice.tone !== 'danger' && (!notice.confirmation || confirmed) ? (
          <NoticeBlock notice={notice} />
        ) : null}
      </div>

      <Fields disabled={busy}>
        <div className="td-field">
          <label htmlFor={fieldId('displayName')} className="td-label">
            Name
          </label>
          <input
            id={fieldId('displayName')}
            name="displayName"
            type="text"
            className="td-input"
            value={draft.displayName}
            maxLength={limits.displayName}
            autoComplete="name"
            aria-required
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${fieldId('displayName')}-error` : undefined}
            onChange={(event) => {
              const displayName = event.target.value;
              setDraft((current) => ({ ...current, displayName }));
            }}
          />
          {nameError ? (
            <p id={`${fieldId('displayName')}-error`} className="td-error">
              {nameError}
            </p>
          ) : null}
        </div>

        <div className="td-field">
          <label htmlFor={fieldId('bio')} className="td-label">
            Bio
          </label>
          <textarea
            id={fieldId('bio')}
            name="bio"
            className="td-input"
            rows={5}
            value={draft.bio}
            maxLength={limits.bio}
            aria-invalid={bioError ? true : undefined}
            aria-describedby={bioError ? `${fieldId('bio')}-error` : undefined}
            onChange={(event) => {
              const bio = event.target.value;
              setDraft((current) => ({ ...current, bio }));
            }}
          />
          {bioError ? (
            <p id={`${fieldId('bio')}-error`} className="td-error">
              {bioError}
            </p>
          ) : null}
        </div>

        <fieldset className="td-fieldset !gap-2">
          <legend className="td-label !mb-1">Skills</legend>
          {draft.skills.length > 0 ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {draft.skills.map((row, index) => {
                const nameId = controlId('skill', row.id, 'name');
                const error = errorFor(nameId);
                return (
                  <li key={row.id} className="td-box grid gap-2">
                    <label htmlFor={nameId} className="sr-only">
                      Skill {index + 1}
                    </label>
                    <input
                      id={nameId}
                      type="text"
                      className="td-input"
                      value={row.name}
                      maxLength={limits.skillName}
                      autoComplete="off"
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${nameId}-error` : undefined}
                      onChange={(event) => setSkillName(row.id, event.target.value)}
                    />
                    {error ? (
                      <p id={`${nameId}-error`} className="td-error !mt-0">
                        {error}
                      </p>
                    ) : null}
                    <RowActions
                      kind="skill"
                      rowId={row.id}
                      index={index}
                      count={draft.skills.length}
                      onUp={() => moveSkill(row.id, -1)}
                      onDown={() => moveSkill(row.id, 1)}
                      onRemove={() => removeSkill(row.id)}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="td-hint !mt-0">Add the skills you want other contributors to see.</p>
          )}
          {skillsError ? (
            <p id={`${addId('skills')}-error`} className="td-error !mt-0">
              {skillsError}
            </p>
          ) : null}
          <div>
            <button
              type="button"
              id={addId('skills')}
              className="td-btn td-btn-sm"
              disabled={draft.skills.length >= limits.skills}
              aria-describedby={skillsError ? `${addId('skills')}-error` : undefined}
              onClick={addSkill}
            >
              Add skill
            </button>
          </div>
        </fieldset>

        <fieldset className="td-fieldset !gap-2">
          <legend className="td-label !mb-1">Links</legend>
          {draft.links.length > 0 ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {draft.links.map((row, index) => {
                const labelId = controlId('link', row.id, 'label');
                const urlId = controlId('link', row.id, 'url');
                const labelError = errorFor(labelId);
                const urlError = errorFor(urlId);
                return (
                  <li key={row.id} className="td-box grid gap-2">
                    <div className="td-field">
                      <label htmlFor={labelId} className="td-label !mb-1">
                        Label
                      </label>
                      <input
                        id={labelId}
                        type="text"
                        className="td-input"
                        value={row.label}
                        maxLength={limits.linkLabel}
                        autoComplete="off"
                        aria-invalid={labelError ? true : undefined}
                        aria-describedby={labelError ? `${labelId}-error` : undefined}
                        onChange={(event) => setLinkPart(row.id, 'label', event.target.value)}
                      />
                      {labelError ? (
                        <p id={`${labelId}-error`} className="td-error">
                          {labelError}
                        </p>
                      ) : null}
                    </div>
                    <div className="td-field">
                      <label htmlFor={urlId} className="td-label !mb-1">
                        URL
                      </label>
                      <input
                        id={urlId}
                        type="url"
                        inputMode="url"
                        className="td-input font-mono text-[13px]"
                        value={row.url}
                        maxLength={limits.url}
                        autoComplete="url"
                        spellCheck={false}
                        aria-invalid={urlError ? true : undefined}
                        aria-describedby={urlError ? `${urlId}-error` : undefined}
                        onChange={(event) => setLinkPart(row.id, 'url', event.target.value)}
                      />
                      {urlError ? (
                        <p id={`${urlId}-error`} className="td-error">
                          {urlError}
                        </p>
                      ) : null}
                    </div>
                    <RowActions
                      kind="link"
                      rowId={row.id}
                      index={index}
                      count={draft.links.length}
                      onUp={() => moveLink(row.id, -1)}
                      onDown={() => moveLink(row.id, 1)}
                      onRemove={() => removeLink(row.id)}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="td-hint !mt-0">Link to your work, portfolio or website.</p>
          )}
          {linksError ? (
            <p id={`${addId('links')}-error`} className="td-error !mt-0">
              {linksError}
            </p>
          ) : null}
          <div>
            <button
              type="button"
              id={addId('links')}
              className="td-btn td-btn-sm"
              disabled={draft.links.length >= limits.links}
              aria-describedby={linksError ? `${addId('links')}-error` : undefined}
              onClick={addLink}
            >
              Add link
            </button>
          </div>
        </fieldset>

        <div className="td-form-actions">
          <SaveButton disabled={busy} />
        </div>
      </Fields>
    </form>
  );
}

/* Form primitives ----------------------------------------------------------- */

function NoticeBlock({ notice }: { notice: Notice }) {
  return (
    <div className="td-notice" data-tone={notice.tone}>
      <p className="font-medium text-[var(--text-primary)]">{notice.title}</p>
      {notice.body ? <p>{notice.body}</p> : null}
    </div>
  );
}

/** Every field disables while its own form is in flight or a reload runs, so typed values cannot change mid-request. */
function Fields({ disabled, children }: { disabled: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <fieldset disabled={disabled || pending} className="td-fieldset !gap-6">
      <legend className="sr-only">Profile</legend>
      {children}
    </fieldset>
  );
}

function SaveButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" className="td-btn td-btn-primary" disabled={disabled || pending}>
        {pending ? 'Saving…' : 'Save'}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? 'Saving' : ''}
      </span>
    </>
  );
}

function RowActions({
  kind,
  rowId,
  index,
  count,
  onUp,
  onDown,
  onRemove,
}: {
  kind: 'skill' | 'link';
  rowId: string;
  index: number;
  count: number;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}) {
  const what = `${kind} ${index + 1}`;
  return (
    <div className="td-form-actions">
      <button
        type="button"
        id={controlId(kind, rowId, 'up')}
        className="td-btn td-btn-sm"
        disabled={index === 0}
        aria-label={`Up: ${what}`}
        onClick={onUp}
      >
        Up
      </button>
      <button
        type="button"
        id={controlId(kind, rowId, 'down')}
        className="td-btn td-btn-sm"
        disabled={index === count - 1}
        aria-label={`Down: ${what}`}
        onClick={onDown}
      >
        Down
      </button>
      <button
        type="button"
        id={controlId(kind, rowId, 'remove')}
        className="td-btn td-btn-ghost td-btn-sm td-btn-danger"
        aria-label={`Remove: ${what}`}
        onClick={onRemove}
      >
        Remove
      </button>
    </div>
  );
}
