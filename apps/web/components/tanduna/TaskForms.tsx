'use client';

import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import type { TaskEffortLevel, TaskModelRequirement } from '@multiplayer/server';
import { guardFormAction } from '../../lib/conversation-form';
import type { TaskActionState, TaskFormAction } from '../../lib/task-form';
import { SubmitButton } from './SubmitButton';
import { providerName } from './TaskModel';

const MODEL_SUGGESTIONS = [
  'gpt-6-astra',
  'gpt-5.6-sol',
  'claude-fable-5-1',
  'claude-opus-5',
  'claude-sonnet-5',
  'gemini-3-pro',
];
type ClientState = TaskActionState & { responseNumber: number };

function useTaskAction(action: TaskFormAction) {
  const guarded = useMemo(
    () =>
      guardFormAction<TaskActionState>(action, () => ({
        status: 'error',
        message:
          'The server did not confirm the change. Your entries are kept. Check the saved quest in another tab before retrying.',
      })),
    [action],
  );
  const recoverable = useMemo(
    () =>
      async (previous: ClientState, formData: FormData): Promise<ClientState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction, pending] = useActionState<ClientState, FormData>(recoverable, {
    status: 'idle',
    responseNumber: 0,
  });
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === 'error') errorRef.current?.focus();
  }, [state]);
  return { state, formAction, pending, errorRef };
}

type CommonProps = { action: TaskFormAction; slug: string; taskId: string };

export function TaskClaimForm({
  action,
  slug,
  taskId,
  release = false,
}: CommonProps & { release?: boolean }) {
  const { state, formAction, pending, errorRef } = useTaskAction(action);
  const [note, setNote] = useState('');
  return (
    <form
      key={state.responseNumber}
      action={formAction}
      // The release button keeps its own width; an error message beside the claim wraps within half of it.
      className={release ? 'grid max-w-[50%] shrink-0 gap-2' : 'td-box grid gap-2'}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {state.status === 'error' ? (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="td-notice outline-none"
          data-tone="danger"
        >
          {state.message}{' '}
          <a href={`/p/${slug}/tasks/${taskId}`} target="_blank" rel="noreferrer">
            Check saved quest
          </a>
        </div>
      ) : null}
      {!release ? (
        <>
          <p className="td-box-title">Nobody yet</p>
          <p className="td-box-text">
            Claim it so nobody doubles up. It’s yours for 48 hours, or as long as your pull request is open.
          </p>
          <input
            className="td-input"
            name="note"
            maxLength={280}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={pending}
            placeholder="Optional note for the team"
            aria-label="Note for the team"
          />
        </>
      ) : null}
      <div>
        <SubmitButton
          pendingLabel={release ? 'Releasing…' : 'Claiming…'}
          className={release ? 'td-btn td-btn-ghost td-btn-sm' : 'td-btn td-btn-primary'}
        >
          {release ? 'Release' : 'Claim quest'}
        </SubmitButton>
      </div>
    </form>
  );
}

export function TaskModelForm({
  action,
  slug,
  taskId,
  requirement,
  effortLevels,
}: CommonProps & {
  requirement: TaskModelRequirement | null;
  effortLevels: readonly TaskEffortLevel[];
}) {
  const { state, formAction, pending, errorRef } = useTaskAction(action);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [minEffort, setMinEffort] = useState('');
  const [note, setNote] = useState(requirement?.note ?? '');
  return (
    <form key={state.responseNumber} action={formAction} className="td-model-form" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="originalModelNote" value={requirement?.note ?? ''} />
      {state.status === 'error' ? (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="td-notice outline-none"
          data-tone="danger"
        >
          {state.message}{' '}
          <a href={`/p/${slug}/tasks/${taskId}`} target="_blank" rel="noreferrer">
            Check saved quest
          </a>
        </div>
      ) : null}
      <fieldset disabled={pending} className="grid min-w-0 gap-3">
        {requirement ? (
          <ul className="td-model-list">
            {requirement.allowed.map((option) => (
              <li
                key={`${option.provider}:${option.model}`}
                className="!flex items-center justify-between gap-2"
              >
                <span className="td-model-meta">
                  {providerName(option.provider)} · {option.model}
                  {option.minEffort ? ` · ${option.minEffort}+` : ''}
                </span>
                <SubmitButton
                  name="remove"
                  value={JSON.stringify([option.provider, option.model])}
                  pendingLabel="Saving…"
                  className="td-btn td-btn-ghost td-btn-sm"
                >
                  Remove
                </SubmitButton>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="td-model-form-row">
          <input
            className="td-input"
            name="provider"
            list="task-providers"
            placeholder="Provider"
            aria-label="Provider"
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
          />
          <input
            className="td-input"
            name="model"
            list="task-models"
            placeholder="Model id"
            aria-label="Model id"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          />
          <select
            className="td-input"
            name="minEffort"
            aria-label="Minimum effort"
            value={minEffort}
            onChange={(event) => setMinEffort(event.target.value)}
          >
            <option value="">Any effort</option>
            {effortLevels.map((level) => (
              <option key={level} value={level}>
                {level}+
              </option>
            ))}
          </select>
        </div>
        <datalist id="task-providers">
          <option value="openai" />
          <option value="anthropic" />
          <option value="google" />
        </datalist>
        <datalist id="task-models">
          {MODEL_SUGGESTIONS.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
        <input
          className="td-input"
          name="modelNote"
          maxLength={280}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Optional note for contributors"
          aria-label="Note for contributors"
        />
        <div className="td-form-actions">
          <SubmitButton pendingLabel="Saving…" name="intent" value="add">
            Add model
          </SubmitButton>
          {requirement ? (
            <>
              <SubmitButton
                pendingLabel="Saving…"
                name="intent"
                value="save"
                className="td-btn td-btn-sm"
              >
                Save note
              </SubmitButton>
              <SubmitButton
                pendingLabel="Saving…"
                name="intent"
                value="clear"
                className="td-btn td-btn-ghost td-btn-sm"
              >
                Clear instructions
              </SubmitButton>
            </>
          ) : null}
        </div>
      </fieldset>
    </form>
  );
}
