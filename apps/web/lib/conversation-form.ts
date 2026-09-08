/**
 * Pure helpers for the channel composer, plus the transport guard both client
 * forms use.
 *
 * The composer keeps the draft exactly as typed: leading indentation and line
 * breaks are part of the message. Trimming is used only to decide whether there is
 * anything to send. A retry nonce makes a resend after a lost response idempotent;
 * `resolveSavedDraft` decides what the client does with the draft once the server
 * has answered with the message it holds for that nonce.
 */

export type ComposerState =
  | { status: 'idle' }
  | { status: 'saved'; id: string; body: string }
  | { status: 'error'; message: string; retryWithNewNonce?: boolean };

export type SavedDraftResolution = 'clear' | 'keep-earlier-saved';

/** True when the draft has no visible characters. The draft itself is never altered. */
export function isBlankDraft(body: string): boolean {
  return body.trim().length === 0;
}

/** The composer fields as submitted. The body is passed through untouched; the nonce is optional. */
export function readComposerFields(formData: FormData): {
  body: string;
  nonce: string | undefined;
} {
  const body = formData.get('body');
  const nonce = formData.get('nonce');
  const nonceText = typeof nonce === 'string' ? nonce.trim() : '';
  return {
    body: typeof body === 'string' ? body : '',
    nonce: nonceText.length > 0 ? nonceText : undefined,
  };
}

/**
 * Browsers submit a textarea's value with CRLF line endings while the live
 * `textarea.value` uses LF. Only the line-ending form differs; indentation and
 * every other character are kept. Used for comparison, never to rewrite a draft.
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * Equal bodies mean the current draft is what the server saved: clear it. A
 * different body means an earlier version of this draft was saved by a previous
 * attempt that never reported back; the current text stays so nothing typed since
 * then is lost, and the caller explains what happened.
 */
export function resolveSavedDraft(savedBody: string, currentDraft: string): SavedDraftResolution {
  return normalizeLineEndings(savedBody) === normalizeLineEndings(currentDraft)
    ? 'clear'
    : 'keep-earlier-saved';
}

/** Client-side retry nonce, unique enough within one channel. */
export function makeNonce(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function')
    return `web-${cryptoObject.randomUUID()}`;
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* Transport guard ---------------------------------------------------------- */

const FRAMEWORK_DIGESTS = ['NEXT_REDIRECT', 'NEXT_NOT_FOUND', 'NEXT_HTTP_ERROR_FALLBACK'];

/**
 * Navigation and not-found signals travel as errors with a framework digest and
 * must keep propagating. Everything else that escapes a form action on the client
 * (a lost connection, an aborted request, a server crash) is an ordinary failure
 * the form should report and survive.
 */
export function isFrameworkControlError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  return (
    typeof digest === 'string' && FRAMEWORK_DIGESTS.some((prefix) => digest.startsWith(prefix))
  );
}

export type FormAction<S> = (state: S, formData: FormData) => Promise<S>;

/**
 * Wraps a form action for `useActionState` so a rejected call becomes a state the
 * form can render instead of an unhandled exception that unmounts the page and
 * loses what was typed. The submitted `FormData` is handed to `onFailure` so the
 * fallback state can carry the entered values. Whether the server saved anything
 * is unknown at that point; callers word the message accordingly.
 */
export function guardFormAction<S>(
  action: FormAction<S>,
  onFailure: (error: unknown, formData: FormData) => S,
): FormAction<S> {
  return async (state, formData) => {
    try {
      return await action(state, formData);
    } catch (error) {
      if (isFrameworkControlError(error)) throw error;
      return onFailure(error, formData);
    }
  };
}
