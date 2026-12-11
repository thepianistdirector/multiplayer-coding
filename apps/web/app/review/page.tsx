import Link from 'next/link';
import { Empty } from '../../components/tanduna/Empty';
import { AppFrame, SiteFrame } from '../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../components/tanduna/LocationBar';
import { Tag } from '../../components/tanduna/Tag';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { waitedFor } from '../../lib/review-queue';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Review · Tanduna' };

/** Pull requests that passed the Gauntlet in the viewer's projects, longest wait first. */
export default async function ReviewPage() {
  const user = await currentActor();
  if (!user) {
    return (
      <SiteFrame viewer={null}>
        <main className="td-page">
          <div className="max-w-lg">
            <h1 className="td-title !text-[24px] !leading-[30px]">Sign in to review</h1>
            <p className="td-sub">Pull requests that passed the Gauntlet in your projects wait here.</p>
            <div className="td-form-actions mt-5">
              <Link href="/auth/sign-in" className="td-btn td-btn-primary">
                Sign in
              </Link>
            </div>
          </div>
        </main>
      </SiteFrame>
    );
  }
  const app = await getApp();
  const items = await app.listReviewQueue(user.id);
  const viewer = { displayName: user.displayName, username: user.username };
  const now = Date.now();

  return (
    <AppFrame viewer={viewer}>
      <Bar crumbs={[{ label: 'Home', href: '/me' }, { label: 'Review' }]} />
      <main className="td-content">
        <ContentTitle title="Review" count={items.length} sub="Pull requests that passed the Gauntlet, oldest first." />
        {items.length > 0 ? (
          <ul className="td-list td-review-list mt-4">
            {items.map((item) => (
              <li key={`${item.projectSlug}-${item.pullNumber}`} className="td-row">
                <div className="td-row-main">
                  <h2 className="td-row-title">{`${item.title} #${item.pullNumber}`}</h2>
                  <p className="td-row-sub !line-clamp-none">
                    {`${item.projectName} · `}
                    <Link href={`/projects/${item.projectSlug}/quests/${item.taskId}`} className="td-link">
                      {item.questTitle}
                    </Link>
                    {item.authorLogin ? ` · @${item.authorLogin}` : ''}
                    {item.changedLines === null
                      ? ''
                      : ` · ${item.changedLines}${item.budget === null ? '' : ` of ${item.budget}`} lines`}
                  </p>
                </div>
                <div className="td-row-meta">
                  <Tag tone="success">Gauntlet passed</Tag>
                  <span className="text-[12px] text-[var(--text-muted)]">{`waiting ${waitedFor(item.passedAt, now)}`}</span>
                  <a href={`${item.htmlUrl}/files`} className="td-btn td-btn-primary" target="_blank" rel="noreferrer">
                    Review files<span className="sr-only"> for {item.title} #{item.pullNumber} on GitHub</span>
                  </a>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty
            align="start"
            title="Nothing waits for review."
            actions={<Link href="/me" className="td-btn">Back to Home</Link>}
            body="A pull request appears here as soon as the Gauntlet passes it, and you get a notice in your inbox."
          />
        )}
      </main>
    </AppFrame>
  );
}
