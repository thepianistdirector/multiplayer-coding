import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { MESSAGE_REACTION_PRESETS } from '@multiplayer/server';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { authReturnEntry } from '../../../../../lib/auth-return';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { ThreadedConversation } from '../../../../../components/tanduna/ThreadedConversation';
import { SubmitButton } from '../../../../../components/tanduna/SubmitButton';
import { humanize } from '../../../../../components/tanduna/labels';
import { setMessageReactionAction } from '../../channels/[channelId]/reaction-actions';
import {
  postThreadReplyAction,
  readMessageThreadAction,
  setThreadSubscriptionAction,
} from './actions';
import { joinThreadAction } from './join-action';

export interface ThreadPageProps {
  params: Promise<{ projectSlug: string; threadId: string }>;
  searchParams?: Promise<{ reply?: string | string[] }>;
}

export default async function ThreadPage({ params, searchParams }: ThreadPageProps) {
  const { projectSlug, threadId } = await params;
  const reply = (await searchParams)?.reply;
  if (reply !== undefined && (typeof reply !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(reply)))
    notFound();
  const user = await currentActor();
  const app = await getApp();
  const history = await loadOrNotFound(async () => {
    try {
      return await app.readMessageThread(
        projectSlug,
        threadId,
        user?.id ?? null,
        reply ? { focus: reply } : {},
      );
    } catch (error) {
      if (isDomainError(error) && error.code === 'INVALID_INPUT') notFound();
      throw error;
    }
  });
  const { project, channel, viewerMembershipRole } = history;
  const destination = `/p/${project.slug}/threads/${threadId}${reply ? `?reply=${reply}` : ''}`;
  const readOnlyNotice =
    user?.usernameClaimedAt === null ? (
      <p>
        <Link href={authReturnEntry('/auth/onboarding', destination)}>Choose your username</Link>{' '}
        before replying to this thread.
      </p>
    ) : viewerMembershipRole ? (
      <p>Your role ({humanize(viewerMembershipRole)}) can read this thread but not reply.</p>
    ) : user ? (
      <>
        <p>
          Join {project.name} to reply in #{channel.name}. Membership is free.
        </p>
        <form action={joinThreadAction} className="mt-3">
          <input type="hidden" name="slug" value={project.slug} />
          <input type="hidden" name="threadId" value={threadId} />
          <SubmitButton pendingLabel="Joining…">Join and return to thread</SubmitButton>
        </form>
      </>
    ) : (
      <p>
        <Link href={authReturnEntry('/auth/sign-in', destination)}>Sign in</Link> and join the
        project to reply to this thread.
      </p>
    );
  return (
    <ThreadedConversation
      key={`${user?.id ?? 'anonymous'}:${threadId}`}
      initialPage={history}
      scope={{ slug: project.slug, threadId, expectedActorId: user?.id ?? null }}
      readAction={readMessageThreadAction}
      replyAction={postThreadReplyAction}
      subscriptionAction={setThreadSubscriptionAction}
      reactionAction={setMessageReactionAction}
      reactionPresets={MESSAGE_REACTION_PRESETS}
      readOnlyNotice={readOnlyNotice}
      focusReplyId={reply}
    />
  );
}
