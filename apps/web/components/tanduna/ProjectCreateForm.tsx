'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type SyntheticEvent } from 'react';
import { useFormStatus } from 'react-dom';
import { guardFormAction } from '../../lib/conversation-form';
import type { FixedOrganization } from '../../lib/organization-project-form';
import { pruneCreationReturnRecords, sessionStorageOrNull } from '../../lib/project-creation-return';
import {
  CATEGORY_MAX,
  CREATOR_PLAN_LINES,
  CREATOR_PLAN_STATUS,
  KINDS,
  LICENSE_MAX,
  NAME_MAX,
  REPOSITORY_RULE,
  SLUG_MAX,
  TAGLINE_MAX,
  VISIBILITIES,
  clearProjectDraft,
  createdProjectHref,
  deriveSlug,
  emptyProjectFormValues,
  fieldId,
  isSlugCustom,
  liveRepositoryChoice,
  mergeDraftValues,
  pricingSentence,
  readProjectDraft,
  readProjectFormValues,
  repositoryVisibilityProblem,
  validateProjectForm,
  writeProjectDraft,
  type ProjectDraft,
  type ProjectField,
  type ProjectFieldError,
  type ProjectFormState,
  type ProjectFormValues,
  type RepositorySetup,
} from '../../lib/project-create-form';
import {
  parseImageSelections,
  serializeImageSelections,
  serializeMediaIds,
  type PendingUploadRecord,
  type ProjectMedia,
} from '../../lib/project-media-form';
import { Icon } from './Icon';
import { kindLabel, visibilityLabel } from './labels';
import { ProjectImageEditor } from './ProjectImageEditor';
import { StoryImagePicker, appendMarkdownBlock } from './StoryImagePicker';
import {
  ProjectRepositoryPicker,
  useRepositoryChoices,
  verificationConcerns,
  verifiedChoiceFor,
} from './ProjectRepositoryPicker';

type ProjectAction = (state: ProjectFormState, formData: FormData) => Promise<ProjectFormState>;

const VISIBILITY_HELP: Record<string, string> = {
  PUBLIC:
    'Listed in Explore. Anyone can read it and join for free. Needs a public repository.',
  UNLISTED: 'Not listed in Explore. Members and invited people can open it.',
  PRIVATE: 'Members and invited people only.',
};

const KIND_HELP: Record<string, string> = {
  OPEN_SOURCE:
    'Code published under an open license. MIT unless you name another under More details.',
  COMMUNITY_JAM: 'A community build, for example for a jam.',
  PRIVATE_COMMERCIAL: 'A commercial product built by a company or startup.',
};

const TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the project was created.';

const REJECTION_TITLE: Record<string, string> = {
  conflict: 'That address is taken.',
  quota: 'Project limit reached.',
  transport: 'The connection failed.',
  repository: 'The repository was not accepted.',
  stale: 'The server refused the request as submitted.',
};

const STALE_CHOICE =
  'Your earlier repository choice is no longer available; it expired or was withdrawn. Your draft is kept. Choose a repository again.';

const DETAIL_FIELDS: ReadonlySet<ProjectField> = new Set(['description', 'category', 'license']);

/** Shared initial state object, so the first render is recognised as revision 0 by identity. */
const INITIAL_STATE: ProjectFormState = { status: 'idle' };

/** The draft's images with the words from a submitted `imageDetails`, when those parse. */
function imagesWithDetails(images: ProjectMedia[], imageDetails: string): ProjectMedia[] {
  const details = parseImageSelections(imageDetails);
  if (!details) return images;
  const byId = new Map(images.map((image) => [image.id, image]));
  const ordered = details.flatMap((detail) => {
    const image = byId.get(detail.id);
    return image ? [{ ...image, altText: detail.altText, caption: detail.caption, isReference: detail.isReference }] : [];
  });
  return ordered.length > 0 ? ordered : images;
}

/**
 * New-project form on the `createProjectWithRepository` contract, in three
 * steps: the repository the project is built from (with the visibility choice
 * that decides which repositories qualify), then the details, then optional
 * images. Details and images are enabled once a live repository is chosen.
 *
 * Every field is controlled so a failed submission keeps what was typed. The
 * slug follows the name until it is edited by hand. The typed values, the
 * chosen repository, the metadata of uploaded images and the key, name and
 * size of uploads the server may hold are kept in sessionStorage under
 * `draftKey` so they survive the GitHub round trip; file bytes never are. A
 * draft is laid over the form only where a field still holds its default, so
 * nothing typed is cleared. Remembered uploads come back as rows without a
 * file, to be matched to the staging area by key rather than uploaded again.
 *
 * A chosen repository is confirmed once by the server before the details are
 * enabled, and the confirmed facts are what the form shows and validates
 * against. A candidate restored from the draft or listed by a reload is not
 * confirmed by that alone; it is verified again. A verification answer counts
 * only for the choice it was requested for, so an old answer cannot unlock a
 * newer choice. The server verifies once more when the project is created.
 *
 * Nothing is submitted until the values pass validation against the confirmed
 * candidate. After a lost connection the form asks for a reload of the
 * repository choices before it lets anyone try again, because the first
 * attempt may have created the project.
 *
 * A `created` answer from the action is the only success signal. On it the form
 * stops accepting submissions and stops writing the draft. When the submitted
 * image details were applied, the draft under this exact key is removed and the
 * page moves to the project. When they could not be confirmed, the draft is kept
 * as the record of the intended words and order, and the page moves to the images
 * page, which offers them for recovery. A link stays on screen in case the move
 * is blocked.
 *
 * After every action response React 19 resets the native form; the `<form>`
 * is keyed on a response revision so DOM and state agree (see the radio note
 * in the earlier version). Typing never changes the revision.
 *
 * With `organization` the form creates inside that fixed organization: the page
 * bound it to the action, the form shows no selector and submits nothing about
 * it, and a confirmed creation moves to the organization's project list. Before
 * GitHub authorization the form stores a per-tab record for the current actor and
 * this target under the OAuth state, so the callback can come back here.
 */
export function ProjectCreateForm({
  action,
  repositorySetup,
  draftKey,
  actorId,
  organization = null,
  cancelHref = '/app',
}: {
  action: ProjectAction;
  repositorySetup: RepositorySetup;
  draftKey: string;
  /** The signed-in actor the page rendered for; binds the GitHub continuation record. */
  actorId: string;
  /** The fixed organization the route bound, or null for a personal creation. */
  organization?: FixedOrganization | null;
  /** Where Cancel goes: the organization's project list, or the personal workspace. */
  cancelHref?: string;
}) {
  const guarded = useMemo(
    () =>
      guardFormAction<ProjectFormState>(action, (_error, formData) => ({
        status: 'rejected',
        reason: 'transport',
        message: TRANSPORT_FAILURE,
        values: readProjectFormValues(formData),
      })),
    [action],
  );
  const [state, formAction] = useActionState<ProjectFormState, FormData>(guarded, INITIAL_STATE);
  const router = useRouter();
  const [values, setValues] = useState<ProjectFormValues>(() =>
    state.status === 'invalid' || state.status === 'rejected' ? state.values : emptyProjectFormValues(),
  );
  const [slugEdited, setSlugEdited] = useState<boolean>(
    () => (state.status === 'invalid' || state.status === 'rejected') && isSlugCustom(state.values),
  );
  /** The confirmed creation, once the action returned it. Nothing else counts as success. */
  const created = state.status === 'created' ? state : null;
  const [images, setImages] = useState<ProjectMedia[]>([]);
  /** Uploads the server may hold, as the editor last reported them. Written to the draft. */
  const [pendingUploads, setPendingUploads] = useState<PendingUploadRecord[]>([]);
  /** What the editor is handed to list again without files: the draft's rows, then a snapshot at each remount. */
  const [restoredPending, setRestoredPending] = useState<PendingUploadRecord[]>([]);
  const pendingUploadsRef = useRef(pendingUploads);
  pendingUploadsRef.current = pendingUploads;
  const [imagesBusy, setImagesBusy] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState<boolean | null>(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const [clientErrors, setClientErrors] = useState<ProjectFieldError[] | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [showImageValidation, setShowImageValidation] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const draftRepositoryName = useRef<string | null>(null);
  /** The draft exactly as it was last written, for the GitHub continuation record. */
  const draftRef = useRef<Omit<ProjectDraft, 'version' | 'savedAt'>>({
    values: emptyProjectFormValues(),
    slugEdited: false,
    images: [],
    repositoryFullName: null,
    pendingUploads: [],
  });

  const repo = useRepositoryChoices(
    { candidates: repositorySetup.candidates, installationUrl: repositorySetup.installationUrl },
    { actorId, organization, snapshot: () => draftRef.current },
  );

  // Records from earlier round trips that ran out are removed; a live one for another attempt
  // stays. A refused storage cleans nothing and never fails the page.
  useEffect(() => {
    pruneCreationReturnRecords(sessionStorageOrNull(), Date.now());
  }, []);

  // One revision per action response. Adjusted during render so the remounted form
  // is committed in the same pass as the new state, never showing a reset radio.
  const [response, setResponse] = useState<{ state: ProjectFormState; revision: number }>({
    state,
    revision: 0,
  });
  if (response.state !== state) {
    setResponse({ state, revision: response.revision + 1 });
    // The remounted editor starts empty; it is handed the rows the server may still hold.
    setRestoredPending(pendingUploadsRef.current);
  }

  /* Draft: read once after mount, write after every change. --------------------- */

  useEffect(() => {
    const draft = readProjectDraft(window.sessionStorage, draftKey);
    if (draft) {
      setValues((current) => mergeDraftValues(current, draft.values));
      setSlugEdited((current) => current || (draft.slugEdited && isSlugCustom(draft.values)));
      setImages((current) => (current.length === 0 ? imagesWithDetails(draft.images, draft.values.imageDetails) : current));
      if (draft.pendingUploads.length > 0) {
        setPendingUploads((current) => (current.length === 0 ? draft.pendingUploads : current));
        setRestoredPending(draft.pendingUploads);
      }
      draftRepositoryName.current = draft.repositoryFullName;
    }
    setHydrated(true);
  }, [draftKey]);

  const submitValues: ProjectFormValues = useMemo(
    () => ({ ...values, orderedMediaIds: serializeMediaIds(images), imageDetails: serializeImageSelections(images) }),
    [values, images],
  );
  /** The listed candidate for the chosen id: enough to name it, not enough to unlock anything. */
  const listed = liveRepositoryChoice(repo.candidates, values.repositoryCandidateId, repo.now);
  /** The server-confirmed candidate for the chosen id, while it is still live. Only this unlocks the details. */
  const selected = verifiedChoiceFor(repo.verification, values.repositoryCandidateId, repo.now);
  const verifying = repo.verification.status === 'verifying' && verificationConcerns(repo.verification, values.repositoryCandidateId);
  const verifyFailed = repo.verification.status === 'failed' && verificationConcerns(repo.verification, values.repositoryCandidateId);

  useEffect(() => {
    if (!hydrated || created) return;
    const draft = {
      values: submitValues,
      slugEdited,
      images,
      repositoryFullName: selected?.fullName ?? listed?.fullName ?? draftRepositoryName.current,
      pendingUploads,
    };
    draftRef.current = draft;
    writeProjectDraft(window.sessionStorage, draftKey, draft);
  }, [hydrated, created, draftKey, submitValues, slugEdited, images, pendingUploads, selected, listed]);

  /* Confirmed creation: the page moves on. The draft goes only when everything in it was applied. */

  useEffect(() => {
    if (!created) return;
    // When the submitted image details could not be confirmed (the saved gallery differed or could
    // not be read back), the draft stays under this exact key: it holds the intended order and
    // words, and the images page offers them for recovery.
    if (created.imageDetailsApplied) clearProjectDraft(window.sessionStorage, draftKey);
    // The GitHub continuation records of this creation have served; records of other attempts stay.
    pruneCreationReturnRecords(sessionStorageOrNull(), Date.now(), (record) => record.draftKey === draftKey);
    router.push(createdProjectHref(created));
  }, [created, draftKey, router]);

  /* Repository choice: keep it only while the server still lists it. ------------- */

  useEffect(() => {
    if (!hydrated) return;
    const id = values.repositoryCandidateId;
    if (id && !liveRepositoryChoice(repo.candidates, id, repo.now)) {
      // A fresh list after GitHub usually carries new ids for the same repositories.
      const byName = draftRepositoryName.current
        ? liveRepositoryChoice(
            repo.candidates,
            repo.candidates.find((choice) => choice.fullName === draftRepositoryName.current)?.id ?? '',
            repo.now,
          )
        : null;
      setValues((current) => ({ ...current, repositoryCandidateId: byName?.id ?? '' }));
      if (!byName) setStaleNotice(STALE_CHOICE);
    }
  }, [hydrated, values.repositoryCandidateId, repo.candidates, repo.now]);

  /* Verification: the server confirms the chosen id once; a rotated id from the answer is adopted. */

  useEffect(() => {
    if (!hydrated) return;
    const id = values.repositoryCandidateId;
    const verification = repo.verification;
    if (verification.status === 'verified' && verification.requestedId === id && verification.candidate.id !== id) {
      draftRepositoryName.current = verification.candidate.fullName;
      setValues((current) => ({ ...current, repositoryCandidateId: verification.candidate.id }));
    }
  }, [hydrated, values.repositoryCandidateId, repo.verification]);

  useEffect(() => {
    if (!hydrated) return;
    const id = values.repositoryCandidateId;
    // A restored or freshly listed id is only a name until the server confirms it. Nothing here
    // re-runs a failed or finished verification for the same id; that is the retry button's job.
    if (!id || !liveRepositoryChoice(repo.candidates, id, repo.now)) return;
    if (verificationConcerns(repo.verification, id)) return;
    void repo.verify(id);
  }, [hydrated, values.repositoryCandidateId, repo.candidates, repo.now, repo.verification, repo.verify]);

  /* Server answer: focus the summary, open what holds an error, ask for a reload after a lost connection. */

  useEffect(() => {
    if (state.status === 'idle') return;
    setClientErrors(null);
    summaryRef.current?.focus();
    if (state.status === 'invalid') {
      if (state.errors.some((error) => DETAIL_FIELDS.has(error.field))) setDetailsOpen(true);
      if (state.errors.some((error) => error.field === 'images')) setShowImageValidation(true);
      if (state.errors.some((error) => error.field === 'repository')) {
        setValues((current) => ({ ...current, repositoryCandidateId: '' }));
        repo.clearVerification();
      }
    }
    if (state.status === 'rejected') {
      // Both leave it unknown whether an earlier attempt succeeded; a reload comes before any retry.
      if (state.reason === 'transport' || state.reason === 'stale') setNeedsReload(true);
      if (state.reason === 'repository') {
        // The verified choice was refused; only a fresh confirmation counts from here.
        setValues((current) => ({ ...current, repositoryCandidateId: '' }));
        repo.clearVerification();
      }
    }
  }, [state, repo.clearVerification]);

  const errors = clientErrors ?? (state.status === 'invalid' ? state.errors : []);
  const errorFor = (field: ProjectField): string | undefined => errors.find((error) => error.field === field)?.message;

  const setName = (name: string) =>
    setValues((current) => ({ ...current, name, slug: deriveSlug(name, current.slug, slugEdited) }));
  const setSlug = (slug: string) => {
    setSlugEdited(slug.trim().length > 0);
    setValues((current) => ({ ...current, slug }));
  };
  const setField = (field: Exclude<ProjectField, 'name' | 'slug' | 'repository' | 'images'>, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));
  const selectRepository = (id: string) => {
    setStaleNotice(null);
    draftRepositoryName.current = repo.candidates.find((choice) => choice.id === id)?.fullName ?? null;
    setValues((current) => ({ ...current, repositoryCandidateId: id }));
    // Starting the verification here supersedes any answer still in flight for an earlier choice.
    void repo.verify(id);
  };
  const retryVerify = () => {
    if (values.repositoryCandidateId) void repo.verify(values.repositoryCandidateId);
  };
  const reloadChoices = useCallback(async () => {
    if (await repo.reload()) setNeedsReload(false);
  }, [repo]);
  const onImagesBusy = useCallback((busy: boolean) => setImagesBusy(busy), []);
  // Written to the draft at once as well as on the next render: the editor reports a row's digest
  // right before its upload request leaves, and a page change in between must not lose it.
  const draftLive = useRef(false);
  draftLive.current = hydrated && !created;
  const onPendingChange = useCallback(
    (records: PendingUploadRecord[]) => {
      setPendingUploads(records);
      if (!draftLive.current) return;
      draftRef.current = { ...draftRef.current, pendingUploads: records };
      // A draft that cannot take the new rows (storage full) would restore an upload without the
      // digest it is about to send; no draft is safer than that one.
      if (!writeProjectDraft(window.sessionStorage, draftKey, draftRef.current)) clearProjectDraft(window.sessionStorage, draftKey);
    },
    [draftKey],
  );

  // Read the element state synchronously: React clears `currentTarget` before a deferred updater runs.
  const onToggleDetails = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setDetailsOpen(open);
  };
  const onTogglePlans = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setPlansOpen(open);
  };

  const visibilityProblem = selected ? repositoryVisibilityProblem(values.visibility, selected) : null;
  const repositoryReady = selected !== null && visibilityProblem === null;
  const canSubmit = created === null && repositoryReady && !imagesBusy && !needsReload && repo.pending === null;
  const submitBlocker = created
    ? 'The project was created. Nothing more is sent from this form.'
    : !repositoryReady
    ? visibilityProblem ??
      (verifying
        ? 'Confirming the repository with GitHub…'
        : verifyFailed
          ? 'The repository was not confirmed. Retry the confirmation or choose another repository.'
          : 'Choose a repository to enable creating the project.')
    : needsReload
      ? 'Reload choices before trying again.'
      : imagesBusy
        ? 'Wait for the images to finish.'
        : null;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!canSubmit) {
      event.preventDefault();
      return;
    }
    const validation = validateProjectForm(submitValues, {
      repository: values.repositoryCandidateId ? selected ?? null : null,
      now: Date.now(),
    });
    if (validation.ok) return;
    event.preventDefault();
    setClientErrors(validation.errors);
    if (validation.errors.some((error) => DETAIL_FIELDS.has(error.field))) setDetailsOpen(true);
    if (validation.errors.some((error) => error.field === 'images')) setShowImageValidation(true);
    requestAnimationFrame(() => summaryRef.current?.focus());
  };

  const detailsTouched = [values.description, values.category, values.license].some((value) => value.trim().length > 0);
  const detailsError = errors.some((error) => DETAIL_FIELDS.has(error.field));
  const visibilityHelpId = `${fieldId('visibility')}-help`;
  const kindHelpId = `${fieldId('kind')}-help`;

  return (
    <form key={response.revision} action={formAction} onSubmit={onSubmit} noValidate className="td-form mt-6">
      <input type="hidden" name="repositoryCandidateId" value={values.repositoryCandidateId} />
      <input type="hidden" name="orderedMediaIds" value={submitValues.orderedMediaIds} />
      <input type="hidden" name="imageDetails" value={submitValues.imageDetails} />

      {created ? (
        <div ref={summaryRef} tabIndex={-1} role="status" className="td-notice outline-none" data-tone="success">
          <p className="font-medium text-[var(--text-primary)]">Project created.</p>
          {created.message ? <p>{created.message}</p> : null}
          {!created.imageDetailsApplied ? (
            <p>
              The project exists, but the submitted image details could not be confirmed: the saved gallery may differ
              from what was submitted, or could not be read back. Your entered words and order are kept on this device.
              Review the saved gallery on the images page, which opens next, before applying your earlier edits.
            </p>
          ) : null}
          <p>
            Taking you there now.{' '}
            <Link href={createdProjectHref(created)}>
              {!created.imageDetailsApplied ? 'Open the images page' : created.organizationSlug ? 'Projects' : 'Open the project'}{' '}
              if nothing happens.
            </Link>
          </p>
        </div>
      ) : null}
      {errors.length > 0 ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`} before the project can be
            created.
          </p>
          <ul className="grid gap-1">
            {errors.map((error) => (
              <li key={`${error.field}:${error.message}`}>
                <a href={`#${fieldId(error.field)}`}>{error.message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.status === 'rejected' && clientErrors === null ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {REJECTION_TITLE[state.reason] ?? 'The server did not accept the project.'}
          </p>
          <p>{state.message}</p>
          {state.reason === 'transport' || state.reason === 'stale' ? (
            <>
              <p>
                {state.reason === 'stale'
                  ? 'Nothing else was changed. Your entries are kept below. Reload the repository choices first and check your projects: an earlier attempt may already have created it, and the same request will not be sent again blindly.'
                  : 'Your entries are kept below. Reload the repository choices first: if the project was created, its address will show as taken on the next attempt. You can also check your projects in another tab.'}
              </p>
              <div className="td-form-actions mt-1">
                <button type="button" className="td-btn td-btn-sm" disabled={repo.pending !== null} onClick={() => void reloadChoices()}>
                  {repo.pending === 'loading' ? 'Loading choices…' : 'Reload choices'}
                </button>
                <a href="/app" target="_blank" rel="noreferrer" className="td-btn td-btn-ghost td-btn-sm">
                  Open your projects in a new tab
                </a>
              </div>
            </>
          ) : state.reason === 'repository' ? (
            <>
              <p>
                Your entries are kept below. If this repository was already used by an earlier attempt, that project may
                exist; check your projects before creating it again. The earlier confirmation no longer counts: reload
                choices if needed, then choose a repository so GitHub can confirm it again.
              </p>
              <div className="td-form-actions mt-1">
                <a href="/app" target="_blank" rel="noreferrer" className="td-btn td-btn-ghost td-btn-sm">
                  Open your projects in a new tab
                </a>
              </div>
            </>
          ) : (
            <p>Nothing was created. Your entries are kept below.</p>
          )}
        </div>
      ) : null}

      {/* Step 1 ------------------------------------------------------------------ */}
      <section aria-labelledby="project-step-repository" className="grid gap-4">
        <StepHeading id="project-step-repository" number={1} title="Repository" done={repositoryReady} />
        <p className="td-hint !mt-0">{REPOSITORY_RULE}</p>

        <fieldset className="td-fieldset !gap-2" aria-describedby={errorFor('visibility') ? `${fieldId('visibility')}-error` : undefined}>
          <legend className="td-label !mb-0" id={fieldId('visibility')}>
            Who can see it
          </legend>
          <div className="td-choices">
            {VISIBILITIES.map((option) => (
              <Pill
                key={option}
                name="visibility"
                value={option}
                checked={values.visibility === option}
                onChange={() => setField('visibility', option)}
                label={visibilityLabel(option)}
                describedBy={visibilityHelpId}
              />
            ))}
          </div>
          <p id={visibilityHelpId} className="td-hint !mt-0">
            {VISIBILITY_HELP[values.visibility] ?? 'Choose who can see the project.'}
          </p>
          {errorFor('visibility') ? (
            <p id={`${fieldId('visibility')}-error`} className="td-error !mt-0">
              {errorFor('visibility')}
            </p>
          ) : null}
        </fieldset>

        <ProjectRepositoryPicker
          candidates={repo.candidates}
          installationUrl={repo.installationUrl}
          identityLogin={repositorySetup.identityLogin}
          returnStatus={repositorySetup.returnStatus}
          selectedId={values.repositoryCandidateId}
          projectVisibility={values.visibility}
          onSelect={selectRepository}
          onReload={() => void reloadChoices()}
          onAuthorize={() => void repo.authorize()}
          onRetryVerify={retryVerify}
          pending={repo.pending}
          error={repo.error}
          verification={repo.verification}
          now={repo.now}
          loadedAt={repo.loadedAt}
          staleNotice={staleNotice}
          fieldError={errorFor('repository')}
        />

        {selected ? (
          <p className="td-help" role="status">
            <Icon name={visibilityProblem ? 'info' : 'check'} />
            <span>
              {visibilityProblem ? (
                visibilityProblem
              ) : (
                <>
                  Building from <b className="font-medium text-[var(--text-primary)]">{selected.fullName}</b> ·{' '}
                  {selected.visibility === 'PUBLIC' ? 'public' : 'private'} · default branch{' '}
                  <span className="font-mono text-[12px]">{selected.defaultBranch}</span> · confirmed by GitHub
                </>
              )}
            </span>
          </p>
        ) : verifying && listed ? (
          <p className="td-help" role="status">
            <Icon name="info" />
            <span>
              Confirming <b className="font-medium text-[var(--text-primary)]">{listed.fullName}</b> with GitHub…
            </span>
          </p>
        ) : null}
      </section>

      {/* Step 2 ------------------------------------------------------------------ */}
      <section aria-labelledby="project-step-details" className="grid gap-4">
        <StepHeading id="project-step-details" number={2} title="Details" done={false} />
        {!repositoryReady ? (
          <p className="td-hint !mt-0" role="status">
            {verifying
              ? 'The details open once GitHub confirms the repository. Anything already typed is kept.'
              : verifyFailed
                ? 'The repository was not confirmed, so the details stay locked. Anything already typed is kept.'
                : 'Choose a repository above to fill in the details. Anything already typed is kept.'}
          </p>
        ) : null}
        <fieldset disabled={!repositoryReady || created !== null} className="td-fieldset !gap-6" style={!repositoryReady ? { opacity: 0.6 } : undefined}>
          <legend className="sr-only">Project details</legend>
          <div className="grid gap-4">
            <Field
              field="name"
              label="Name"
              value={values.name}
              onChange={setName}
              error={errorFor('name')}
              required
              maxLength={NAME_MAX}
              autoComplete="off"
            />
            <Field
              field="slug"
              label="Address"
              hint={`/p/${values.slug.trim() || '…'} · follows the name until you edit it.`}
              value={values.slug}
              onChange={setSlug}
              error={errorFor('slug')}
              required
              maxLength={SLUG_MAX}
              autoComplete="off"
              mono
            />
            <Field
              field="tagline"
              label="Tagline"
              hint="One line, shown in Explore."
              value={values.tagline}
              onChange={(value) => setField('tagline', value)}
              error={errorFor('tagline')}
              required
              maxLength={TAGLINE_MAX}
            />
          </div>

          <fieldset className="td-fieldset !gap-2" aria-describedby={errorFor('kind') ? `${fieldId('kind')}-error` : undefined}>
            <legend className="td-label !mb-0" id={fieldId('kind')}>
              Kind
            </legend>
            <div className="td-choices">
              {KINDS.map((option) => (
                <Pill
                  key={option}
                  name="kind"
                  value={option}
                  checked={values.kind === option}
                  onChange={() => setField('kind', option)}
                  label={kindLabel(option)}
                  describedBy={kindHelpId}
                />
              ))}
            </div>
            <p id={kindHelpId} className="td-hint !mt-0">
              {KIND_HELP[values.kind] ?? 'Choose what kind of project this is.'}
            </p>
            {errorFor('kind') ? (
              <p id={`${fieldId('kind')}-error`} className="td-error !mt-0">
                {errorFor('kind')}
              </p>
            ) : null}
          </fieldset>

          <div className="grid gap-3">
            <p className="td-hint !mt-0" role="status">
              {pricingSentence(values)}
            </p>
            {values.visibility === 'PUBLIC' ? (
              <details className="td-details" open={plansOpen} onToggle={onTogglePlans}>
                <summary>
                  What creating costs
                  <span className="td-details-note">free during beta</span>
                </summary>
                <div className="td-details-body grid gap-3">
                  <ul className="m-0 grid gap-1 pl-4 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
                    {CREATOR_PLAN_LINES.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  <p className="td-hint !mt-0">{CREATOR_PLAN_STATUS}</p>
                </div>
              </details>
            ) : null}
          </div>

          <details className="td-details" open={detailsOpen ?? (detailsTouched || detailsError)} onToggle={onToggleDetails}>
            <summary>
              More details
              <span className="td-details-note">optional: description, category, license</span>
            </summary>
            <div className="td-details-body grid gap-4">
              <Field
                field="description"
                label="Description"
                hint="Supports headings, bullet lists and images placed below from step 3, shown at that point of the description on the project page."
                value={values.description}
                onChange={(value) => setField('description', value)}
                error={errorFor('description')}
                multiline
                rows={4}
              />
              {/* Places one of the selected or staged images from step 3 at the end of the description. Nothing is written or uploaded here. */}
              <StoryImagePicker
                images={images}
                disabled={!repositoryReady || created !== null}
                onInsert={(markdown) => {
                  setField('description', appendMarkdownBlock(values.description, markdown));
                  setDetailsOpen(true);
                }}
              />
              <div className="td-field-grid td-field-grid-2">
                <Field
                  field="category"
                  label="Category"
                  hint="Blank files it under “tools”."
                  value={values.category}
                  onChange={(value) => setField('category', value)}
                  error={errorFor('category')}
                  maxLength={CATEGORY_MAX}
                  placeholder="games, science, developer-tools"
                />
                <Field
                  field="license"
                  label="License"
                  hint="SPDX identifier. Open source records MIT when blank."
                  value={values.license}
                  onChange={(value) => setField('license', value)}
                  error={errorFor('license')}
                  maxLength={LICENSE_MAX}
                  placeholder="MIT"
                  mono
                />
              </div>
            </div>
          </details>
        </fieldset>
      </section>

      {/* Step 3 ------------------------------------------------------------------ */}
      <section aria-labelledby="project-step-images" className="grid gap-4" id={fieldId('images')} tabIndex={-1}>
        <StepHeading id="project-step-images" number={3} title="Images" note="optional" done={false} />
        <p className="td-hint !mt-0">
          Up to six images for the project page. The first is the cover; each needs alt text before the project is
          created.
        </p>
        <div style={!repositoryReady ? { opacity: 0.6 } : undefined}>
          <ProjectImageEditor
            value={images}
            onChange={setImages}
            disabled={!repositoryReady || created !== null}
            onBusyChange={onImagesBusy}
            showValidation={showImageValidation}
            restoredPending={restoredPending}
            onPendingChange={onPendingChange}
          />
        </div>
        {images.length > 0 ? (
          <p className="td-hint !mt-0">
            To place one of these images in the description,{' '}
            <button
              type="button"
              className="td-link"
              disabled={!repositoryReady || created !== null}
              onClick={() => {
                setDetailsOpen(true);
                requestAnimationFrame(() => document.getElementById(fieldId('description'))?.focus());
              }}
            >
              open More details
            </button>{' '}
            and use the image picker under it.
          </p>
        ) : null}
      </section>

      <div className="grid gap-2">
        <div className="td-form-actions">
          <CreateButton disabled={!canSubmit} done={created !== null} label={organization ? 'Create' : 'Create project'} concise={organization !== null} />
          <Link href={cancelHref} className="td-btn">
            Cancel
          </Link>
        </div>
        {submitBlocker ? (
          <p className="td-hint !mt-0" role="status">
            {submitBlocker}
          </p>
        ) : (
          <p className="td-hint !mt-0">
            You become the owner. {selected?.fullName} is recorded as the repository.
          </p>
        )}
      </div>
    </form>
  );
}

/** Exposed for the page that lands after creation, so the draft does not reappear on the next new project. */
export function discardProjectDraft(draftKey: string): void {
  if (typeof window === 'undefined') return;
  clearProjectDraft(window.sessionStorage, draftKey);
}

/* Form primitives ----------------------------------------------------------- */

function CreateButton({
  disabled,
  done = false,
  label = 'Create project',
  concise = false,
}: {
  disabled: boolean;
  done?: boolean;
  label?: string;
  /** Organization context: one-word done and pending wording. Personal copy is the default. */
  concise?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" className="td-btn td-btn-primary" disabled={disabled || pending}>
        {done ? (concise ? 'Created' : 'Project created') : pending ? 'Creating…' : label}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? (concise ? 'Creating' : 'Creating project') : ''}
      </span>
    </>
  );
}

function StepHeading({ id, number, title, note, done }: { id: string; number: number; title: string; note?: string; done: boolean }) {
  return (
    <h2 id={id} className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-medium leading-[1.3]">
      <span
        aria-hidden="true"
        className="inline-flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border text-[12px] font-medium"
        style={
          done
            ? { borderColor: 'var(--accent-primary)', background: 'var(--accent-soft)', color: 'var(--accent-secondary)' }
            : { borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }
        }
      >
        {done ? <Icon name="check" size={12} /> : number}
      </span>
      <span className="sr-only">Step {number}: </span>
      {title}
      {note ? <span className="text-[12.5px] font-normal text-[var(--text-muted)]">{note}</span> : null}
      {done ? <span className="sr-only"> (done)</span> : null}
    </h2>
  );
}

function Field({
  field,
  label,
  hint,
  value,
  onChange,
  error,
  multiline = false,
  rows = 3,
  required = false,
  maxLength,
  placeholder,
  autoComplete,
  mono = false,
}: {
  field: ProjectField;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  autoComplete?: string;
  mono?: boolean;
}) {
  const id = fieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter((item): item is string => Boolean(item)).join(' ') || undefined;
  const shared = {
    id,
    name: field,
    value,
    className: mono ? 'td-input font-mono text-[13px]' : 'td-input',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
    maxLength,
    placeholder,
  } as const;
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
        {required ? <span className="sr-only"> (required)</span> : null}
      </label>
      {multiline ? (
        <textarea
          {...shared}
          rows={rows}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next);
          }}
        />
      ) : (
        <input
          {...shared}
          type="text"
          autoComplete={autoComplete ?? 'off'}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next);
          }}
        />
      )}
      {hint ? (
        <p id={hintId} className="td-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="td-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A radio rendered as a compact pill. The input stays real for keyboard and assistive technology. */
function Pill({
  name,
  value,
  checked,
  onChange,
  label,
  describedBy,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  describedBy: string;
}) {
  const id = `${name}-${value}`;
  return (
    <label htmlFor={id} className="td-choice-pill">
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        aria-describedby={describedBy}
      />
      {label}
    </label>
  );
}
