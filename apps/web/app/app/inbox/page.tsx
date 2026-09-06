import { TaskReviewMessages } from '../../../components/tanduna/TaskReviewMessages';
import type { TaskReviewMessagePage, InboxPage as InboxPageResult } from '@multiplayer/server';
import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { AppNavLinks } from '../../../components/tanduna/AppNav';
import { AppFrame } from '../../../components/tanduna/Frame';
import { InboxTriage } from '../../../components/tanduna/InboxTriage';
import styles from '../../../components/tanduna/InboxTriage.module.css';
import { Bar, ContentTitle, Seg } from '../../../components/tanduna/LocationBar';
import { requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import {
  CURSOR_PROBLEM,
  INBOX_CATEGORIES,
  INBOX_PATH,
  INBOX_STATES,
  buildInboxHref,
  categoryHref,
  categoryLabel,
  invalidIntentRejection,
  parseInboxSearchParams,
  readDomainErrorCode,
  readInboxIntent,
  serverRejection,
  stateHref,
  stateLabel,
  toInboxQuery,
  toInboxRowView,
  viewLabel,
  type InboxActionState,
  type InboxEmptyContext,
  type SearchParamValue,
} from '../../../lib/inbox-triage';
import { listActorProjects } from '../../../lib/scoped';

/**
 * The one server action behind the triage surface. It dispatches on the hidden
 * `intent` field, awaits the AppContract mutation and file persistence, and only
 * then returns the saved records. Rejections are returned as state, never thrown,
 * so the client can keep filter, page and selection intact and offer a retry.
 */
async function inboxTriageAction(_previous: InboxActionState, formData: FormData): Promise<InboxActionState> {
  'use server';
  const user = await requireActor();
  const intent = readInboxIntent(formData);
  if (!intent || (intent.kind === 'archive' && intent.notificationIds.length === 0)) {
    return invalidIntentRejection(intent);
  }
  const app = await getApp();
  let result: InboxActionState;
  try {
    if (intent.kind === 'read') {
      const saved = await app.markNotificationRead(user.id, intent.notificationId, intent.read);
      await saveApp(app);
      result = { status: 'read-saved', intent, saved: toInboxRowView(saved) };
    } else {
      const archived = await app.archiveNotifications(user.id, intent.notificationIds);
      await saveApp(app);
      result = { status: 'archived', intent, archived: archived.map(toInboxRowView) };
    }
  } catch (error) {
    return serverRejection(error, intent);
  }
  revalidatePath(INBOX_PATH);
  return result;
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const user = await requireActor();
  const app = await getApp();
  const params = await searchParams;
  const parsed = parseInboxSearchParams(params);
  const problems = [...parsed.problems];
  let query = parsed.query;

  const projects = await listActorProjects(app, user.id);

  let page: InboxPageResult;
  try {
    page = await app.queryInbox(user.id, toInboxQuery(query));
  } catch (error) {
    // A marker the server will not decode is ordinary page input: show the first page and say so.
    if (query.cursor && readDomainErrorCode(error) === 'INVALID_INPUT') {
      problems.push(CURSOR_PROBLEM);
      query = { ...query, cursor: null };
      page = await app.queryInbox(user.id, toInboxQuery(query));
    } else {
      throw error;
    }
  }

  let reviewMessages: TaskReviewMessagePage | null = null;
  const reviewCursor = params.reviewCursor;
  try {
    if (reviewCursor !== undefined && typeof reviewCursor !== 'string') throw new Error('Invalid review message cursor');
    reviewMessages = await app.listTaskReviewMessages(user.id, { limit: 10, ...(reviewCursor ? { cursor: reviewCursor } : {}) });
  } catch {
    // This independent read must not hide ordinary notifications or report a failed review write.
  }
  const reviewLatestHref = buildInboxHref(query);
  const reviewOlderHref = reviewMessages?.nextCursor
    ? `${reviewLatestHref}${reviewLatestHref.includes('?') ? '&' : '?'}reviewCursor=${encodeURIComponent(reviewMessages.nextCursor)}`
    : null;

  let emptyContext: InboxEmptyContext | null = null;
  if (page.items.length === 0) {
    const [active, archived] = await Promise.all([
      app.queryInbox(user.id, { state: 'ALL', limit: 1 }),
      app.queryInbox(user.id, { state: 'ARCHIVED', limit: 1 }),
    ]);
    emptyContext = { hasActive: active.items.length > 0, hasArchived: archived.items.length > 0 };
  }

  const rows = page.items.map(toInboxRowView);
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({
        slug: project.slug,
        name: project.name,
        visibility: project.visibility,
      }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'Inbox' }]} meta={viewLabel(query)} />
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Inbox"
          sub="Newest first. Archiving keeps a notification out of the active views without deleting it."
        />

        {problems.length > 0 ? (
          <div role="note" className="td-notice mt-4" data-tone="accent">
            <p className="font-medium text-[var(--text-primary)]">Part of this address was not understood.</p>
            {problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
            <p>
              <Link href={INBOX_PATH}>Open the default Inbox view</Link>
            </p>
          </div>
        ) : null}

        <TaskReviewMessages page={reviewMessages} olderHref={reviewOlderHref} latestHref={reviewLatestHref} />

        <div className={styles.filters}>
          <Seg
            label="View"
            items={INBOX_STATES.map((state) => ({
              label: stateLabel(state),
              href: stateHref(query, state),
              current: query.state === state,
            }))}
          />
          <nav aria-label="Category" className={styles.categories}>
            <Link
              href={categoryHref(query, null)}
              className="td-chip"
              aria-current={query.category === null ? 'true' : undefined}
            >
              Any category
            </Link>
            {INBOX_CATEGORIES.map((category) => (
              <Link
                key={category}
                href={categoryHref(query, category)}
                className="td-chip"
                aria-current={query.category === category ? 'true' : undefined}
              >
                {categoryLabel(category)}
              </Link>
            ))}
          </nav>
        </div>

        <InboxTriage
          key={buildInboxHref(query)}
          action={inboxTriageAction}
          query={query}
          rows={rows}
          nextCursor={page.nextCursor}
          emptyContext={emptyContext}
        />
      </main>
    </AppFrame>
  );
}
