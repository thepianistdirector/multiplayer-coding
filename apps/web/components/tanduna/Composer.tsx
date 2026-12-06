'use client';

import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  guardFormAction,
  isBlankDraft,
  makeNonce,
  type ComposerState,
} from '../../lib/conversation-form';
import { SubmitButton } from './SubmitButton';
import {
  confirmConversationDraft,
  conversationDraftGeneration,
  isCurrentConversationDraft,
  keepConversationDraft,
  readConversationDraft,
} from '../../lib/conversation-draft';

type ComposerAction = (state: ComposerState, formData: FormData) => Promise<ComposerState>;
type ComposerResult = ComposerState & { attemptNonce?: string };
interface ComposerProps {
  action: ComposerAction;
  channelId: string;
  channelName: string;
  slug: string;
  actorId: string;
  threadId?: string;
}

type Notice = { tone: 'success' | 'danger' | 'accent'; text: string };

const TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the message was sent. Your draft is kept. Send it again; it will not post twice.';

/**
 * Focused message composer.
 *
 * The draft is controlled so a failed response never clears it. A retry nonce
 * travels with each attempt; when the server answers with the message it holds
 * for that nonce, the draft is cleared only if it still matches what was saved.
 * A lost connection becomes a notice, not a crash: the guard turns the rejected
 * call into an error state while the form and draft stay mounted. Cmd/Ctrl+Enter
 * sends; Enter alone adds a line, so multi-line messages keep their indentation
 * and breaks.
 */
export function Composer(props: ComposerProps) {
  const destination = props.threadId
    ? `/p/${props.slug}/threads/${props.threadId}`
    : `/p/${props.slug}/channels/${props.channelId}`;
  return (
    <ScopedComposer
      key={JSON.stringify([props.actorId, destination])}
      {...props}
      destination={destination}
    />
  );
}

function ScopedComposer({
  action,
  channelId,
  channelName,
  slug,
  actorId,
  threadId,
  destination,
}: ComposerProps & { destination: string }) {
  const label = threadId ? `Reply to thread in #${channelName}` : `Message #${channelName}`;
  const inputId = threadId ? `thread-composer-${threadId}` : 'composer-body';
  const guarded = useMemo(() => {
    const run = guardFormAction<ComposerState>(action, () => ({
      status: 'error',
      message: TRANSPORT_FAILURE,
    }));
    return async (previous: ComposerResult, formData: FormData): Promise<ComposerResult> => {
      const attemptNonce = String(formData.get('nonce') ?? '');
      const { attemptNonce: _attemptNonce, ...previousState } = previous;
      const result = await run(previousState, formData);
      return { ...result, attemptNonce };
    };
  }, [action]);
  const [state, formAction] = useActionState<ComposerResult, FormData>(guarded, { status: 'idle' });
  const [draft, setDraft] = useState('');
  const [nonce, setNonce] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const draftRef = useRef('');
  const nonceRef = useRef('');
  const editedRef = useRef(false);
  const generationRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // Generated after mount so the server-rendered markup and the hydrated markup agree.
  const initialize = useCallback(() => {
    if (generationRef.current !== null) return;
    const saved = readConversationDraft(actorId, destination);
    generationRef.current = conversationDraftGeneration();
    // Hydration preserves the live textarea value, including typing before React
    // could observe onChange. The initial server-rendered value is always empty.
    const initialBody = textareaRef.current?.value ?? '';
    // The reply action trims and accepts only this bounded retry grammar. A
    // malformed restored reply nonce cannot have been accepted by that action.
    // Channel actions accept broader identities, so keep their original nonce.
    const savedNonce = saved?.nonce;
    const recoverableNonce =
      savedNonce && (!threadId || /^[A-Za-z0-9_-]{1,200}$/.test(savedNonce.trim()));
    const restored = {
      body: editedRef.current ? draftRef.current : initialBody || saved?.body || '',
      nonce: recoverableNonce ? savedNonce : makeNonce(),
    };
    draftRef.current = restored.body;
    nonceRef.current = restored.nonce;
    setDraft(restored.body);
    setNonce(restored.nonce);
    setMemoryOnly(
      keepConversationDraft(actorId, destination, restored, generationRef.current) !== 'stored',
    );
  }, [actorId, destination, threadId]);
  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (state.status === 'idle') return;
    const version = generationRef.current;
    if (
      version === null ||
      !isCurrentConversationDraft(actorId, version) ||
      state.attemptNonce !== nonceRef.current
    )
      return;
    if (state.status === 'error') {
      // Same nonce on the next attempt: a retry cannot post the message twice.
      // A confirmed scope conflict proves this nonce cannot have posted here.
      if (state.retryWithNewNonce) {
        const nextNonce = makeNonce();
        nonceRef.current = nextNonce;
        setNonce(nextNonce);
        setMemoryOnly(
          keepConversationDraft(
            actorId,
            destination,
            { body: draftRef.current, nonce: nextNonce },
            version,
          ) !== 'stored',
        );
      }
      setNotice({ tone: 'danger', text: state.message });
      return;
    }
    const confirmed = confirmConversationDraft(
      actorId,
      destination,
      state.attemptNonce!,
      state.body,
      version,
    );
    if (!confirmed) return;
    draftRef.current = confirmed.draft.body;
    nonceRef.current = confirmed.draft.nonce;
    setDraft(confirmed.draft.body);
    setNonce(confirmed.draft.nonce);
    setMemoryOnly(confirmed.persistence !== 'stored');
    if (confirmed.cleared) {
      setNotice({ tone: 'success', text: threadId ? 'Reply posted.' : 'Message posted.' });
    } else {
      setNotice({
        tone: 'accent',
        text: 'An earlier version of this message was already saved and is in the thread above. Your current draft is kept; send it again to post the edited text as a new message.',
      });
    }
  }, [state, actorId, destination, threadId]);

  // Failures get focus so the explanation is read and the retry is one Tab away.
  useEffect(() => {
    if (notice?.tone === 'danger') noticeRef.current?.focus();
  }, [notice]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (
      !nonceRef.current ||
      generationRef.current === null ||
      !isCurrentConversationDraft(actorId, generationRef.current)
    ) {
      event.preventDefault();
      setNotice({
        tone: 'danger',
        text: 'The conversation is still loading. Your draft is kept; try again in a moment.',
      });
      return;
    }
    if (isBlankDraft(draftRef.current)) {
      event.preventDefault();
      setNotice({ tone: 'danger', text: 'Type a message before sending.' });
      textareaRef.current?.focus();
    }
  };

  // Element state is read synchronously; React clears currentTarget before deferred updaters run.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      className="td-composer"
      aria-label={threadId ? label : `Write in #${channelName}`}
    >
      <input type="hidden" name="channelId" value={channelId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="expectedActorId" value={actorId} />
      {threadId ? <input type="hidden" name="threadId" value={threadId} /> : null}
      <input type="hidden" name="nonce" value={nonce} />
      {notice ? (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role={notice.tone === 'danger' ? 'alert' : 'status'}
          className="td-notice mb-2 outline-none"
          data-tone={notice.tone}
        >
          {notice.text}
        </p>
      ) : null}
      <div className="td-composer-box">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <textarea
          id={inputId}
          ref={textareaRef}
          name="body"
          rows={3}
          maxLength={threadId ? 10000 : undefined}
          value={draft}
          placeholder={threadId ? 'Reply to this thread…' : `Message #${channelName}`}
          onChange={(event) => {
            const next = event.target.value;
            editedRef.current = true;
            draftRef.current = next;
            setDraft(next);
            initialize();
            setMemoryOnly(
              keepConversationDraft(
                actorId,
                destination,
                { body: next, nonce: nonceRef.current },
                generationRef.current!,
              ) !== 'stored',
            );
          }}
          onKeyDown={onKeyDown}
          autoComplete="off"
        />
        <div className="td-composer-foot">
          <p className="td-composer-hint" aria-live="polite">
            {memoryOnly ? (
              'Draft recovery is unavailable. Keep this page open.'
            ) : (
              <>
                <kbd className="td-kbd">⌘</kbd> or <kbd className="td-kbd">Ctrl</kbd> +{' '}
                <kbd className="td-kbd">Enter</kbd> sends. Enter adds a line.
              </>
            )}
          </p>
          <SubmitButton
            disabled={!nonce}
            pendingLabel="Sending…"
            className="td-btn td-btn-primary td-btn-sm"
          >
            Send
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
