import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { Icon } from '../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group, Seg, ViewBar } from '../../../../components/tanduna/LocationBar';
import { Tag } from '../../../../components/tanduna/Tag';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { getJamTiming, normalizeJamDemoHref } from '../../../../lib/jam-form';
import { loadOrNotFound } from '../../../../lib/not-found';
import { getJamBySlug } from '../../../../lib/scoped';

export default async function JamGallery({ params }: { params: Promise<{ jamSlug: string }> }) {
  const { jamSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { jam, gallery } = await loadOrNotFound(() => getJamBySlug(app, jamSlug));
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const timing = getJamTiming(jam.startsAt, jam.endsAt, Date.now());

  return (
    <SiteFrame viewer={viewer}>
      <Bar
        crumbs={[
          { label: 'Build jams', href: '/jams' },
          { label: jam.name, href: `/jams/${jam.slug}` },
          { label: 'Submissions' },
        ]}
      />
      <ViewBar>
        <Seg
          label="Build jam sections"
          items={[
            { label: 'Overview', href: `/jams/${jam.slug}`, current: false },
            {
              label: 'Submissions',
              href: `/jams/${jam.slug}/submissions`,
              current: true,
              count: gallery.length,
            },
          ]}
        />
      </ViewBar>
      <main className="td-content td-content-wide">
        <ContentTitle
          title={`${jam.name} submissions`}
          sub="Working entries shared by registered teams. Scores are shown as recorded; no winner is inferred here."
          tags={<Tag tone={timing.tone}>{timing.label}</Tag>}
          count={gallery.length}
        />

        <Group id="jam-submissions" title="Gallery" count={plural(gallery.length, 'submission')}>
          {gallery.length > 0 ? (
            <ul className="td-list">
              {gallery.map((item) => {
                const href = normalizeJamDemoHref(item.demoUrl);
                return (
                  <li key={item.id} className="td-row">
                    <Icon name="box" className="shrink-0 text-[var(--text-muted)]" />
                    <div className="td-row-main">
                      {href ? (
                        <a href={href} target="_blank" rel="noreferrer" className="td-row-title">
                          {item.title}
                        </a>
                      ) : (
                        <p className="td-row-title m-0">{item.title}</p>
                      )}
                      <p className="td-row-sub">{item.demoUrl}</p>
                    </div>
                    <div className="td-row-meta">
                      <Tag dot={false}>Average {item.averageScore}</Tag>
                      {href ? (
                        <a href={href} target="_blank" rel="noreferrer" className="td-btn td-btn-sm">
                          Open demo
                          <Icon name="external" size={13} />
                        </a>
                      ) : (
                        <span>Demo link unavailable</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              title="No submissions yet."
              body="Registered teams will appear here after they share a submission."
              actions={
                <Link href={`/jams/${jam.slug}`} className="td-btn td-btn-sm">
                  View jam
                </Link>
              }
            />
          )}
        </Group>
      </main>
    </SiteFrame>
  );
}
