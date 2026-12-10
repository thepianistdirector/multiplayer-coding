import Link from 'next/link';
import { AppNavLinks } from '../../../components/tanduna/AppNav';
import { Empty } from '../../../components/tanduna/Empty';
import { AppFrame, SiteFrame } from '../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../components/tanduna/LocationBar';
import { Tag } from '../../../components/tanduna/Tag';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { waitedFor } from '../../../lib/review-queue';
import { listActorProjects } from '../../../lib/scoped';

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
  const [projects, items] = await Promise.all([listActorProjects(app, user.id), app.listReviewQueue(user.id)]);
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      viewer={viewer}
    />
  );
  const now = Date.now();

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Review' }]} />
      <main className="td-content">
        <ContentTitle title="Review" sub="Pull requests that passed the Gauntlet in your projects. The longest wait is first." />
        {items.length > 0 ? (
          <ul className="td-list mt-4">
            {items.map((item) => (
              <li key={`${item.projectSlug}-${item.pullNumber}`} className="td-row">
                <div className="td-row-main">
                  {/* GitHub's "Files changed" tab, where a review starts. */}
                  <a href={`${item.htmlUrl}/files`} className="td-row-title" target="_blank" rel="noreferrer">
                    {`${item.title} #${item.pullNumber}`}
                  </a>
                  <p className="td-row-sub !line-clamp-none">
                    {`${item.projectName} · `}
                    <Link href={`/projects/${item.projectSlug}/tasks/${item.taskId}`} className="td-link">
                      {item.questTitle}
                    </Link>
                    {item.authorLogin ? ` · @${item.authorLogin}` : ''}
                    {item.changedLines === null
                      ? ''
                      : ` · ${item.changedLines}${item.budget === null ? '' : ` of ${item.budget}`} lines`}
                  </p>
                </div>
                <div className="td-row-meta">
                  <Tag tone="success">Passed</Tag>
                  <span className="text-[12px] text-[var(--text-muted)]">{`waiting ${waitedFor(item.passedAt, now)}`}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty
            align="start"
            title="Nothing waits for review."
            body="A pull request appears here as soon as the Gauntlet passes it, and you get a notice in your inbox."
          />
        )}
      </main>
    </AppFrame>
  );
}
