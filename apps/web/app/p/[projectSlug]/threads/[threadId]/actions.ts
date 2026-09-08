'use server';

import { isDomainError } from '@multiplayer/domain';
import type {
  MessageThreadPage,
  MessageThreadQuery,
  MessageThreadSummary,
} from '@multiplayer/server';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import type { MessageThreadScope, ThreadResult } from '../../../../../lib/message-threads';
import {
  isBlankDraft,
  readComposerFields,
  type ComposerState,
} from '../../../../../lib/conversation-form';

function validScope(scope: MessageThreadScope): boolean {
  return Boolean(
    scope &&
    typeof scope === 'object' &&
    typeof scope.slug === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(scope.slug) &&
    scope.slug.length <= 200 &&
    typeof scope.threadId === 'string' &&
    /^[A-Za-z0-9_-]{1,200}$/.test(scope.threadId) &&
    (scope.expectedActorId === null ||
      (typeof scope.expectedActorId === 'string' &&
        scope.expectedActorId.length > 0 &&
        scope.expectedActorId.length <= 200)),
  );
}

function failed(error: unknown): { status: 'error'; message: string; reload: boolean } {
  if (isDomainError(error) && ['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'].includes(error.code)) {
    return {
      status: 'error',
      message: 'This thread is unavailable. Your draft is kept.',
      reload: true,
    };
  }
  return {
    status: 'error',
    message: 'The server could not confirm this request. Try again.',
    reload: false,
  };
}

export async function readMessageThreadAction(
  scope: MessageThreadScope,
  query: MessageThreadQuery,
): Promise<ThreadResult<MessageThreadPage>> {
  if (!validScope(scope))
    return { status: 'error', message: 'Reload this thread to continue.', reload: true };
  try {
    const user = await currentActor();
    if ((user?.id ?? null) !== scope.expectedActorId)
      return {
        status: 'error',
        message: 'Your session changed. Reload this thread to continue.',
        reload: true,
      };
    const app = await getApp();
    return {
      status: 'ok',
      value: await app.readMessageThread(scope.slug, scope.threadId, user?.id ?? null, query),
    };
  } catch (error) {
    if (isDomainError(error) && error.code === 'INVALID_INPUT')
      return {
        status: 'error',
        message: 'This reply position is unavailable. Choose Latest to continue.',
        reload: false,
      };
    return failed(error);
  }
}

export async function postThreadReplyAction(
  scope: MessageThreadScope,
  formData: FormData,
): Promise<ComposerState> {
  if (!validScope(scope) || !scope.expectedActorId)
    return {
      status: 'error',
      message: 'Sign in and return to this thread before replying. Your draft is kept.',
    };
  try {
    const user = await currentActor();
    if (!user || user.id !== scope.expectedActorId)
      return {
        status: 'error',
        message:
          'Your session changed. Sign in with the same account and return to this thread. Your draft is kept.',
      };
    const { body, nonce } = readComposerFields(formData);
    if (isBlankDraft(body)) return { status: 'error', message: 'Type a reply before sending.' };
    if (!nonce || !/^[A-Za-z0-9_-]{1,200}$/.test(nonce))
      return {
        status: 'error',
        message: 'The reply is not ready to send. Try again once the page has loaded.',
      };
    const app = await getApp();
    const reply = await app.postThreadReply(user.id, scope.slug, scope.threadId, body, nonce);
    await saveApp(app);
    return { status: 'saved', id: reply.id, body: reply.body };
  } catch (error) {
    if (isDomainError(error) && error.code === 'INVALID_INPUT')
      return {
        status: 'error',
        message:
          'This reply could not be accepted. Check its length and try again. Your draft is kept.',
      };
    if (
      isDomainError(error) &&
      error.code === 'CONFLICT' &&
      error.details.kind === 'THREAD_NONCE_SCOPE'
    )
      return {
        status: 'error',
        message:
          'This attempt belongs to a different conversation. Your draft is kept. Send again to use a new attempt.',
        retryWithNewNonce: true,
      };
    return { status: 'error', message: failed(error).message };
  }
}

export async function setThreadSubscriptionAction(
  scope: MessageThreadScope,
  active: boolean,
): Promise<ThreadResult<MessageThreadSummary>> {
  if (!validScope(scope) || !scope.expectedActorId || typeof active !== 'boolean')
    return { status: 'error', message: 'Reload this thread to subscribe.', reload: true };
  try {
    const user = await currentActor();
    if (!user || user.id !== scope.expectedActorId)
      return {
        status: 'error',
        message: 'Your session changed. Reload this thread to subscribe.',
        reload: true,
      };
    const app = await getApp();
    const value = await app.setThreadSubscription(user.id, scope.slug, scope.threadId, active);
    await saveApp(app);
    return { status: 'ok', value };
  } catch (error) {
    return failed(error);
  }
}
