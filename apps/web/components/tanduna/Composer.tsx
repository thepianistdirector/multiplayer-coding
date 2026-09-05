'use client';

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  guardFormAction,
  isBlankDraft,
  makeNonce,
  resolveSavedDraft,
  type ComposerState,
} from '../../lib/conversation-form';
import { SubmitButton } from './SubmitButton';

type ComposerAction = (state: ComposerState, formData: FormData) => Promise<ComposerState>;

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
export function Composer({
  action,
  channelId,
  channelName,
  slug,
}: {
  action: ComposerAction;
  channelId: string;
  channelName: string;
  slug: string;
}) {
  const guarded = useMemo(
    () => guardFormAction<ComposerState>(action, () => ({ status: 'error', message: TRANSPORT_FAILURE })),
    [action],
  );
  const [state, formAction] = useActionState<ComposerState, FormData>(guarded, { status: 'idle' });
  const [draft, setDraft] = useState('');
  const [nonce, setNonce] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // Generated after mount so the server-rendered markup and the hydrated markup agree.
  useEffect(() => {
    setNonce(makeNonce());
  }, []);

  useEffect(() => {
    if (state.status === 'idle') return;
    if (state.status === 'error') {
      // Same nonce on the next attempt: a retry cannot post the message twice.
      setNotice({ tone: 'danger', text: state.message });
      return;
    }
    if (resolveSavedDraft(state.body, draftRef.current) === 'clear') {
      setDraft('');
      setNotice({ tone: 'success', text: 'Message posted.' });
    } else {
      setNotice({
        tone: 'accent',
        text: 'An earlier version of this message was already saved and is in the thread above. Your current draft is kept; send it again to post the edited text as a new message.',
      });
    }
    setNonce(makeNonce());
  }, [state]);

  // Failures get focus so the explanation is read and the retry is one Tab away.
  useEffect(() => {
    if (notice?.tone === 'danger') noticeRef.current?.focus();
  }, [notice]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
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
    <form action={formAction} onSubmit={onSubmit} className="td-composer" aria-label={`Write in #${channelName}`}>
      <input type="hidden" name="channelId" value={channelId} />
      <input type="hidden" name="slug" value={slug} />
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
        <label htmlFor="composer-body" className="sr-only">
          Message #{channelName}
        </label>
        <textarea
          id="composer-body"
          ref={textareaRef}
          name="body"
          rows={3}
          value={draft}
          placeholder={`Message #${channelName}`}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
          }}
          onKeyDown={onKeyDown}
          autoComplete="off"
        />
        <div className="td-composer-foot">
          <p className="td-composer-hint">
            <kbd className="td-kbd">⌘</kbd> or <kbd className="td-kbd">Ctrl</kbd> + <kbd className="td-kbd">Enter</kbd>{' '}
            sends. Enter adds a line.
          </p>
          <SubmitButton pendingLabel="Sending…" className="td-btn td-btn-primary td-btn-sm">
            Send
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
