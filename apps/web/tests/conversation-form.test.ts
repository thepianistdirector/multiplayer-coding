import { expect, test } from 'vitest';
import { guardFormAction, isFrameworkControlError } from '../lib/conversation-form';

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
