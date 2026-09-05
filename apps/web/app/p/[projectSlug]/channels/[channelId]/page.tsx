import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { isDomainError } from '@multiplayer/domain';
import { Avatar } from '../../../../../components/tanduna/Avatar';
import { Composer } from '../../../../../components/tanduna/Composer';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar } from '../../../../../components/tanduna/LocationBar';
import { MessageTime, messageTimestamp } from '../../../../../components/tanduna/MessageTime';
import { Tag } from '../../../../../components/tanduna/Tag';
import { humanize, plural } from '../../../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { isBlankDraft, readComposerFields, type ComposerState } from '../../../../../lib/conversation-form';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { getScopedChannel } from '../../../../../lib/scoped';

async function sendAction(_previous: ComposerState, formData: FormData): Promise<ComposerState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const channelId = String(formData.get('channelId'));
  const slug = String(formData.get('slug'));
  // The body travels untouched: indentation and line breaks are part of the message.
  const { body, nonce } = readComposerFields(formData);
  if (isBlankDraft(body)) return { status: 'error', message: 'Type a message before sending.' };
  // Same nonce on a retry returns the message already saved for it instead of posting twice.
  const posted = await loadOrNotFoundAsync(() => app.postMessage(user.id, channelId, body, nonce)).then(
    (message) => ({ ok: true as const, message }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!posted.ok) {
    if (isDomainError(posted.error) && posted.error.code === 'INVALID_INPUT') {
      return { status: 'error', message: posted.error.message };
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
  const { project, channel, messages } = await loadOrNotFound(() =>
    getScopedChannel(app, projectSlug, channelId, user?.id ?? null),
  );
  const canWrite = user ? (await app.capabilitiesFor(user.id, project)).has('channel.write') : false;

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: `#${channel.name}` }]}
        meta={<span>{plural(messages.length, 'message')}</span>}
      />
      <div className="td-content">
        <h1 className="sr-only">#{channel.name}</h1>
        {messages.length === 0 ? (
          <Empty
            title="No messages yet."
            body={canWrite ? 'Start the conversation below.' : 'Members start the conversation here.'}
          />
        ) : (
          <ol className="td-thread" aria-label={`Messages in #${channel.name}`}>
            {messages.map((message) => {
              const at = messageTimestamp(message);
              return (
                <li key={message.id} className="td-msg">
                  <Avatar name={message.authorDisplayName} />
                  <div className="min-w-0">
                    <div className="td-msg-head">
                      <span className="td-msg-author">{message.authorDisplayName}</span>
                      {message.authorType !== 'HUMAN' ? <Tag tone="muted">{humanize(message.authorType)}</Tag> : null}
                      {at !== null ? <MessageTime at={at} /> : null}
                    </div>
                    <p className="td-msg-body">{message.body}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {canWrite ? (
        <Composer action={sendAction} channelId={channel.id} channelName={channel.name} slug={project.slug} />
      ) : (
        <div className="td-composer">
          <p className="td-notice">
            {user ? (
              <>
                Join {project.name} to write in #{channel.name}. Membership is free.{' '}
                <Link href={`/projects/${project.slug}`}>About and join</Link>
              </>
            ) : (
              <>
                <Link href="/auth/sign-in">Sign in</Link> and join the project to write in #{channel.name}.
              </>
            )}
          </p>
        </div>
      )}
    </>
  );
}
