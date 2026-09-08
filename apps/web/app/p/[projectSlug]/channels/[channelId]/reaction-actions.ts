'use server';

import { isDomainError } from '@multiplayer/domain';
import type { MessageReactionKey } from '@multiplayer/server';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import type { ChannelHistoryScope } from '../../../../../lib/channel-history';
import type { MessageReactionResult } from '../../../../../lib/message-reactions';

export async function setMessageReactionAction(
  scope: ChannelHistoryScope,
  messageId: string,
  key: MessageReactionKey,
  active: boolean,
): Promise<MessageReactionResult> {
  if (
    !scope ||
    typeof scope !== 'object' ||
    typeof scope.slug !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(scope.slug) ||
    scope.slug.length > 200 ||
    typeof scope.channelId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(scope.channelId) ||
    typeof scope.expectedActorId !== 'string' ||
    !scope.expectedActorId ||
    scope.expectedActorId.length > 200 ||
    typeof messageId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(messageId) ||
    typeof active !== 'boolean'
  ) {
    return { status: 'error', message: 'Reload this conversation to react.', reload: true };
  }
  try {
    const user = await currentActor();
    if (!user || user.id !== scope.expectedActorId) {
      return { status: 'error', message: 'Your session changed. Reload to react.', reload: true };
    }
    const app = await getApp();
    const value = await app.setMessageReaction(
      user.id,
      scope.slug,
      scope.channelId,
      messageId,
      key,
      active,
    );
    await saveApp(app);
    return { status: 'saved', value };
  } catch (error) {
    if (
      isDomainError(error) &&
      ['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT', 'INVALID_INPUT'].includes(error.code)
    ) {
      return {
        status: 'error',
        message: 'This reaction is unavailable. Reload the conversation to continue.',
        reload: true,
      };
    }
    return {
      status: 'error',
      message: 'The server could not confirm your reaction. Retry to confirm it.',
      reload: false,
    };
  }
}
