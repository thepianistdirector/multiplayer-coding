'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import { readJamProjectId, type JamRegistrationState } from '../../lib/jam-form';
import { Icon } from './Icon';
import { SubmitButton } from './SubmitButton';

export type JamProjectOption = {
  id: string;
  name: string;
  slug: string;
  registration: { id: string; name: string } | null;
};
type RegisterAction = (state: JamRegistrationState, formData: FormData) => Promise<JamRegistrationState>;
type ClientJamRegistrationState = JamRegistrationState & { responseNumber: number };

const TRANSPORT_FAILURE =
  'The connection failed before the server answered. It is unknown whether the team was registered, so check before trying again.';

export function JamRegisterForm({
  action,
  jamId,
  projects,
}: {
  action: RegisterAction;
  jamId: string;
  projects: JamProjectOption[];
}) {
  const initialProjectId = projects[0]?.id ?? '';
  const guarded = useMemo(
    () =>
      guardFormAction<JamRegistrationState>(action, (_error, formData) => ({
        status: 'rejected',
        message: TRANSPORT_FAILURE,
        projectId: readJamProjectId(formData),
      })),
    [action],
  );
  const recoverableAction = useMemo(
    () =>
      async (
        previous: ClientJamRegistrationState,
        formData: FormData,
      ): Promise<ClientJamRegistrationState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction] = useActionState<ClientJamRegistrationState, FormData>(
    recoverableAction,
    { status: 'idle', responseNumber: 0 },
  );
  const [projectId, setProjectId] = useState(() => (state.status === 'idle' ? initialProjectId : state.projectId));
  const summaryRef = useRef<HTMLDivElement>(null);
  const selected = projects.find((project) => project.id === projectId) ?? projects[0];
  const selectedIsRegistered =
    Boolean(selected?.registration) || (state.status === 'saved' && state.projectId === selected?.id);

  useEffect(() => {
    if (state.status !== 'idle') summaryRef.current?.focus();
  }, [state]);

  useEffect(() => {
    if (state.status !== 'idle' && projects.some((project) => project.id === state.projectId)) {
      setProjectId(state.projectId);
    }
  }, [projects, state]);

  if (projects.length === 0) {
    return (
      <div className="td-empty">
        <p className="td-empty-title">You need a project to enter.</p>
        <p>Create a project first, then return here to register it as your team.</p>
        <div className="td-empty-actions">
          <Link href="/app/projects/new" className="td-btn td-btn-sm td-btn-primary">
            <Icon name="plus" size={14} />
            New project
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form key={state.responseNumber} action={formAction} noValidate className="td-form !gap-4">
      {state.status === 'invalid' || state.status === 'rejected' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">Team registration was not confirmed.</p>
          <p>{state.message}</p>
          <p>Your project choice is kept below.</p>
        </div>
      ) : null}
      {state.status === 'saved' ? (
        <div ref={summaryRef} tabIndex={-1} role="status" className="td-notice outline-none" data-tone="success">
          <p className="font-medium text-[var(--text-primary)]">Team registered.</p>
          <p>{state.projectName} is now registered for this build jam.</p>
          <p>
            <Link href={`/p/${state.projectSlug}`}>Open project</Link>
          </p>
        </div>
      ) : null}
      {state.status === 'idle' && selectedIsRegistered && selected ? (
        <div ref={summaryRef} tabIndex={-1} role="status" className="td-notice outline-none" data-tone="success">
          <p className="font-medium text-[var(--text-primary)]">Team already registered.</p>
          <p>{selected.name} is registered for this build jam.</p>
          <p>
            <Link href={`/p/${selected.slug}`}>Open project</Link>
          </p>
        </div>
      ) : null}

      <input type="hidden" name="jamId" value={jamId} />
      <div className="td-field">
        <label htmlFor="jam-project" className="td-label">
          Project
        </label>
        <select
          id="jam-project"
          name="projectId"
          value={projectId}
          className="td-input"
          aria-invalid={state.status === 'invalid' ? true : undefined}
          aria-describedby="jam-project-help"
          onChange={(event) => setProjectId(event.target.value)}
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
        <p id="jam-project-help" className="td-hint">
          Choose the Tanduna project your team will enter. The team name uses your Tanduna username.
        </p>
      </div>

      <div className="td-form-actions">
        {selectedIsRegistered ? (
          <span className="td-hint inline-flex items-center gap-1" aria-label={`${selected?.name} is registered`}>
            <Icon name="check" size={14} />
            Registered
          </span>
        ) : (
          <SubmitButton pendingLabel="Registering...">Register team</SubmitButton>
        )}
        {selected ? (
          <Link href={`/p/${selected.slug}`} className="td-btn td-btn-ghost">
            View project
          </Link>
        ) : null}
      </div>
    </form>
  );
}
