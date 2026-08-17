import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedChannel } from '../../../../../lib/scoped';

async function send(formData: FormData) {
  'use server';
  const channelId = String(formData.get('channelId'));
  const body = String(formData.get('body'));
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() => app.postMessage(user.id, channelId, body));
  await saveApp(app);
}

export default async function ChannelPage({
  params,
}: {
  params: Promise<{ projectSlug: string; channelId: string }>;
}) {
  const { projectSlug, channelId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { channel, messages } = await loadOrNotFound(() =>
    getScopedChannel(app, projectSlug, channelId, user?.id ?? null),
  );
  return (
    <main className="flex h-screen flex-col">
      <header className="border-b border-[var(--border-subtle)] px-6 py-3">#{channel.name}</header>
      <div className="flex-1 space-y-3 overflow-auto p-6">
        {messages.length === 0 ? (
          <p className="text-[var(--text-muted)]">No messages yet. Start the conversation.</p>
        ) : null}
        {messages.map((message) => (
          <article key={message.id}>
            <div className="text-xs text-[var(--text-muted)]">{message.authorDisplayName}</div>
            <p>{message.body}</p>
          </article>
        ))}
      </div>
      {user ? (
        <form action={send} className="border-t border-[var(--border-subtle)] p-4">
          <input type="hidden" name="channelId" value={channelId} />
          <input
            name="body"
            placeholder="Message #channel"
            className="w-full rounded-control border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
          />
        </form>
      ) : (
        <p className="p-4 text-[var(--text-muted)]">Sign in to write.</p>
      )}
    </main>
  );
}
