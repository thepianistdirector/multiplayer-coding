import Link from 'next/link';
import { Empty } from '../../components/tanduna/Empty';
import { SiteFrame } from '../../components/tanduna/Frame';
import { Icon } from '../../components/tanduna/Icon';
import { Tag } from '../../components/tanduna/Tag';
import { plural } from '../../components/tanduna/labels';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { formatJamMoment, getJamTiming } from '../../lib/jam-form';
import { listPublicJams } from '../../lib/scoped';

export default async function JamsPage() {
  const user = await currentActor();
  const app = await getApp();
  const jams = await listPublicJams(app);
  const now = Date.now();
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <header className="td-title-row">
          <div className="min-w-0">
            <h1 className="td-title !text-[24px] !leading-[30px]">Build jams</h1>
            <p className="td-sub">Time-bound events where teams enter a Tanduna project and share a working submission.</p>
          </div>
          {user?.isJamHost ? (
            <div className="td-bar-actions">
              <Link href="/app/jams/new" className="td-btn td-btn-sm">
                <Icon name="plus" size={14} />
                New build jam
              </Link>
            </div>
          ) : null}
        </header>

        <section className="td-group" aria-labelledby="build-jams-list">
          <div className="td-group-head">
            <h2 id="build-jams-list">All build jams</h2>
            <span className="td-group-count">{plural(jams.length, 'jam')}</span>
          </div>
          {jams.length > 0 ? (
            <ul className="td-list">
              {jams.map((jam) => {
                const timing = getJamTiming(jam.startsAt, jam.endsAt, now);
                const nextMoment = timing.phase === 'upcoming' ? jam.startsAt : jam.endsAt;
                const momentLabel = timing.phase === 'upcoming' ? 'Starts' : timing.phase === 'ended' ? 'Ended' : 'Ends';
                return (
                  <li key={jam.id} className="td-row">
                    <Icon name="flag" className="shrink-0 text-[var(--text-muted)]" />
                    <div className="td-row-main">
                      <Link href={`/jams/${jam.slug}`} className="td-row-title">
                        {jam.name}
                      </Link>
                      <p className="td-row-sub">{jam.description}</p>
                    </div>
                    <div className="td-row-meta">
                      <Tag tone={timing.tone}>{timing.label}</Tag>
                      <time dateTime={new Date(nextMoment).toISOString()}>
                        {momentLabel} {formatJamMoment(nextMoment)} UTC
                      </time>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              title="No build jams yet."
              body="Published build jams will appear here with their saved schedule and tracks."
              actions={
                user?.isJamHost ? (
                  <Link href="/app/jams/new" className="td-btn td-btn-sm td-btn-primary">
                    New build jam
                  </Link>
                ) : undefined
              }
            />
          )}
        </section>
      </main>
    </SiteFrame>
  );
}
