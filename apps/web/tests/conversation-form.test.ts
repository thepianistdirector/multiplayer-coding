import { expect, test } from 'vitest';
import {
  guardFormAction,
  isBlankDraft,
  isFrameworkControlError,
  makeNonce,
  normalizeLineEndings,
  readComposerFields,
  resolveSavedDraft,
} from '../lib/conversation-form';

test('blank detection trims only for the test, not for the value', () => {
  expect(isBlankDraft('')).toBe(true);
  expect(isBlankDraft('   \n\t\n')).toBe(true);
  expect(isBlankDraft('  x')).toBe(false);
});

test('the body is read exactly as typed, including indentation and line breaks', () => {
  const form = new FormData();
  const typed = '    indented first line\n\n  second paragraph\n';
  form.set('body', typed);
  form.set('nonce', '  web-abc  ');
  const fields = readComposerFields(form);
  expect(fields.body).toBe(typed);
  expect(fields.nonce).toBe('web-abc');
});

test('a missing or empty nonce is reported as undefined so the server generates one', () => {
  const form = new FormData();
  form.set('body', 'hello');
  expect(readComposerFields(form).nonce).toBeUndefined();
  form.set('nonce', '   ');
  expect(readComposerFields(form).nonce).toBeUndefined();
});

test('an authoritative save of the same text clears the draft; a different text keeps it', () => {
  expect(resolveSavedDraft('same', 'same')).toBe('clear');
  expect(resolveSavedDraft('earlier version', 'earlier version, now edited')).toBe('keep-earlier-saved');
  expect(resolveSavedDraft('a\nb', 'a\nb ')).toBe('keep-earlier-saved');
});

test('CRLF from form submission and LF from the textarea are the same draft; indentation still counts', () => {
  const saved = '  Linear UI local check — shared plans\r\n    Keep this indented second line.';
  const textarea = '  Linear UI local check — shared plans\n    Keep this indented second line.';
  expect(resolveSavedDraft(saved, textarea)).toBe('clear');
  expect(resolveSavedDraft('one\r\ntwo\r\n', 'one\ntwo\n')).toBe('clear');
  expect(resolveSavedDraft('one\rtwo', 'one\ntwo')).toBe('clear');
  // A genuinely different draft is retained even when only whitespace differs.
  expect(resolveSavedDraft('  a\r\n    b', '  a\n   b')).toBe('keep-earlier-saved');
  expect(resolveSavedDraft('a\r\nb', 'a\nb\nc')).toBe('keep-earlier-saved');
  expect(normalizeLineEndings('x\r\ny\rz\n')).toBe('x\ny\nz\n');
});

test('nonces are distinct', () => {
  const seen = new Set(Array.from({ length: 50 }, () => makeNonce()));
  expect(seen.size).toBe(50);
  for (const nonce of seen) expect(nonce.startsWith('web-')).toBe(true);
});

test('framework control errors are recognised by digest only', () => {
  expect(isFrameworkControlError({ digest: 'NEXT_REDIRECT;push;/p/x;307;' })).toBe(true);
  expect(isFrameworkControlError({ digest: 'NEXT_NOT_FOUND' })).toBe(true);
  expect(isFrameworkControlError(new TypeError('Failed to fetch'))).toBe(false);
  expect(isFrameworkControlError(null)).toBe(false);
  expect(isFrameworkControlError('NEXT_REDIRECT')).toBe(false);
});

type State = { status: 'idle' } | { status: 'saved' } | { status: 'error'; message: string; body: string };

test('a lost connection becomes a renderable state carrying the submitted values', async () => {
  const failing = async (): Promise<State> => {
    throw new TypeError('Failed to fetch');
  };
  const guarded = guardFormAction<State>(failing, (error, formData) => ({
    status: 'error',
    message: error instanceof Error ? error.message : 'failed',
    body: String(formData.get('body')),
  }));
  const form = new FormData();
  form.set('body', '  kept draft\n');
  await expect(guarded({ status: 'idle' }, form)).resolves.toEqual({
    status: 'error',
    message: 'Failed to fetch',
    body: '  kept draft\n',
  });
});

test('successful results pass through and navigation signals keep propagating', async () => {
  const succeeding = async (): Promise<State> => ({ status: 'saved' });
  const guardedOk = guardFormAction<State>(succeeding, () => ({ status: 'error', message: 'x', body: '' }));
  await expect(guardedOk({ status: 'idle' }, new FormData())).resolves.toEqual({ status: 'saved' });

  const redirecting = async (): Promise<State> => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;push;/p/new-project;307;' });
  };
  const guardedRedirect = guardFormAction<State>(redirecting, () => ({ status: 'error', message: 'x', body: '' }));
  await expect(guardedRedirect({ status: 'idle' }, new FormData())).rejects.toMatchObject({
    digest: expect.stringContaining('NEXT_REDIRECT'),
  });
});
