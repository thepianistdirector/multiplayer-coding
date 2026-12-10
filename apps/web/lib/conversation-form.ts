/** The transport guard client forms use. */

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
