import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { MESSAGE_REACTION_PRESETS } from '@multiplayer/server';
import { setMessageReactionAction } from './reaction-actions';
import { isDomainError } from '@multiplayer/domain';
import { authReturnEntry } from '../../../../../lib/auth-return';
import { SubmitButton } from '../../../../../components/tanduna/SubmitButton';
import { joinConversationAction } from './actions';
import { ChannelHistory } from '../../../../../components/tanduna/ChannelHistory';
import { acknowledgeChannelReadAction, readChannelHistoryAction } from './history-actions';
import { Composer } from '../../../../../components/tanduna/Composer';
import { Bar } from '../../../../../components/tanduna/LocationBar';
import { humanize } from '../../../../../components/tanduna/labels';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import {
  isBlankDraft,
  readComposerFields,
  type ComposerState,
} from '../../../../../lib/conversation-form';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';

async function sendAction(_previous: ComposerState, formData: FormData): Promise<ComposerState> {
  'use server';
  const user = await currentActor();
  if (!user || user.id !== formData.get('expectedActorId')) {
    return {
      status: 'error',
      message:
        'Your session changed. Your draft is kept. Sign in with the same account and return to this conversation.',
    };
  }
  const app = await getApp();
  const channelId = String(formData.get('channelId'));
  const slug = String(formData.get('slug'));
  // The body travels untouched: indentation and line breaks are part of the message.
  const { body, nonce } = readComposerFields(formData);
  if (isBlankDraft(body)) return { status: 'error', message: 'Type a message before sending.' };
  // Same nonce on a retry returns the message already saved for it instead of posting twice.
  const posted = await loadOrNotFoundAsync(() =>
    app.postMessage(user.id, channelId, body, nonce),
  ).then(
    (message) => ({ ok: true as const, message }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!posted.ok) {
    if (isDomainError(posted.error) && posted.error.code === 'INVALID_INPUT') {
      return { status: 'error', message: posted.error.message };
    }
    if (
      isDomainError(posted.error) &&
      posted.error.code === 'CONFLICT' &&
      posted.error.details.kind === 'THREAD_NONCE_SCOPE'
    ) {
      return {
        status: 'error',
        message:
          'This attempt belongs to a different conversation. Your draft is kept. Send again to use a new attempt.',
        retryWithNewNonce: true,
      };
    }
    throw posted.error;
  }
  await saveApp(app);
  revalidatePath(`/p/${slug}/channels/${channelId}`);
  return { status: 'saved', id: posted.message.id, body: posted.message.body };
}

export default async function ChannelPage({
  params,
}: {
  params: Promise<{ projectSlug: string; channelId: string }>;
}) {
  const { projectSlug, channelId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const history = await loadOrNotFound(() =>
    app.readChannelHistory(projectSlug, channelId, user?.id ?? null),
  );
  const { project, channel, viewerMembershipRole } = history;
  const destination = `/p/${project.slug}/channels/${channel.id}`;
  const needsUsername = user?.usernameClaimedAt === null;
  const canWrite = user
    ? (await app.capabilitiesFor(user.id, project)).has('channel.write')
    : false;

  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: `#${channel.name}` },
        ]}
      />
      <ChannelHistory
        key={`${user?.id ?? 'anonymous'}:${channel.id}:${history.readState === null ? 'nonmember' : 'member'}`}
        initialPage={history}
        scope={{ slug: project.slug, channelId: channel.id, expectedActorId: user?.id ?? null }}
        readAction={readChannelHistoryAction}
        acknowledgeAction={acknowledgeChannelReadAction}
        reactionAction={setMessageReactionAction}
        reactionPresets={MESSAGE_REACTION_PRESETS}
        canWrite={canWrite}
      />
      {canWrite && !needsUsername ? (
        <Composer
          key={`${user!.id}:${channel.id}`}
          actorId={user!.id}
          action={sendAction}
          channelId={channel.id}
          channelName={channel.name}
          slug={project.slug}
        />
      ) : (
        <div className="td-composer">
          <div className="td-notice">
            {needsUsername ? (
              <p>
                <Link href={authReturnEntry('/auth/onboarding', destination)}>
                  Choose your username
                </Link>{' '}
                before joining this conversation.
              </p>
            ) : viewerMembershipRole ? (
              <p>
                Your role ({humanize(viewerMembershipRole)}) can read this conversation but not
                post.
              </p>
            ) : user ? (
              <>
                Join {project.name} to write in #{channel.name}. Membership is free.{' '}
                <Link href={`/projects/${project.slug}`}>About the project</Link>
                <form action={joinConversationAction} className="mt-3">
                  <input type="hidden" name="slug" value={project.slug} />
                  <input type="hidden" name="channelId" value={channel.id} />
                  <SubmitButton pendingLabel="Joining…">
                    Join and return to conversation
                  </SubmitButton>
                </form>
              </>
            ) : (
              <>
                <Link href={authReturnEntry('/auth/sign-in', destination)}>Sign in</Link> and join
                the project to write in #{channel.name}.
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
