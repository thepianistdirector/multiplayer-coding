'use server';

import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import type { ChannelHistoryPage, ChannelHistoryQuery, ChannelReadState } from '@multiplayer/server';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import type { ChannelHistoryResult, ChannelHistoryScope } from '../../../../../lib/channel-history';

function validScope(scope: ChannelHistoryScope): boolean {
  return scope !== null && typeof scope === 'object'
    && typeof scope.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(scope.slug)
    && scope.slug.length <= 200
    && typeof scope.channelId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(scope.channelId)
    && (scope.expectedActorId === null
      || (typeof scope.expectedActorId === 'string' && scope.expectedActorId.length > 0
        && scope.expectedActorId.length <= 200));
}

function failed<T>(error: unknown): ChannelHistoryResult<T> {
  if (isDomainError(error)) {
    if (['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'].includes(error.code)) {
      return { status: 'error', message: 'This conversation is unavailable. Reload to continue.', reload: true };
    }
    if (error.code === 'INVALID_INPUT') {
      return { status: 'error', message: 'This history position is unavailable. Open Latest to continue.', reload: false };
    }
  }
  return { status: 'error', message: 'The server could not confirm the request. Try again.', reload: false };
}

const changedSession = {
  status: 'error',
  message: 'Your session changed. Reload this conversation to continue.',
  reload: true,
} as const;

export async function readChannelHistoryAction(
  scope: ChannelHistoryScope,
  query: ChannelHistoryQuery,
): Promise<ChannelHistoryResult<ChannelHistoryPage>> {
  if (!validScope(scope)) return { status: 'error', message: 'Reload this conversation to continue.', reload: true };
  try {
    const user = await currentActor();
    if ((user?.id ?? null) !== scope.expectedActorId) return changedSession;
    const app = await getApp();
    const value = await app.readChannelHistory(scope.slug, scope.channelId, user?.id ?? null, query);
    return { status: 'ok', value };
  } catch (error) {
    return failed(error);
  }
}

export async function acknowledgeChannelReadAction(
  scope: ChannelHistoryScope,
  throughMessageId: string,
): Promise<ChannelHistoryResult<ChannelReadState>> {
  if (!validScope(scope)) return { status: 'error', message: 'Reload this conversation to continue.', reload: true };
  try {
    const user = await currentActor();
    if (!user || user.id !== scope.expectedActorId) return changedSession;
    const app = await getApp();
    const value = await app.advanceChannelRead(user.id, scope.slug, scope.channelId, throughMessageId);
    await saveApp(app);
    revalidatePath(`/p/${scope.slug}`, 'layout');
    return { status: 'ok', value };
  } catch (error) {
    return failed(error);
  }
}
