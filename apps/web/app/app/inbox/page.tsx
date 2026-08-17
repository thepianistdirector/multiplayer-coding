import { requireActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';

export default async function InboxPage() {
  const user = await requireActor();
  const app = await getApp();
  const items = await app.inbox(user.id);
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Inbox</h1>
      <ul className="mt-4">
        {items.map((item) => (
          <li key={item.id} className="border-b border-[var(--border-subtle)] py-3">
            <b>{item.title}</b>
            <div className="text-sm text-[var(--text-muted)]">{item.body}</div>
          </li>
        ))}
      </ul>
    </main>
  );
}
