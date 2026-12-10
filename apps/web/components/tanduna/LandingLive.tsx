import Link from 'next/link';
import type { ReactNode } from 'react';
import type { LandingData } from '../../lib/landing';
import { openQuestCount } from '../../lib/quest-board';
import { ProjectGrid } from './DiscoveryCampaigns';
import { Icon } from './Icon';
import { plural } from './labels';
import styles from './Landing.module.css';

/*
 * The parts of the home page that come from saved rows. The page around them is sent first and
 * these stream in when the database answers. `data` resolves to null when it cannot be read.
 */
type Live = { data: Promise<LandingData | null> };

/** One quest anyone can take right now, under the hero. */
export async function LandingQuest({ data }: Live) {
  const quest = (await data)?.quest;
  if (!quest) return null;
  return (
    <p className={styles.liveQuest}>
      <span className={styles.liveLabel}>Open now</span>
      <Link href={quest.href} className={styles.liveLink}>
        {quest.title}
      </Link>
      <span className={styles.liveProject}>in {quest.project}</span>
    </p>
  );
}

/** Holds the quest line's height until it arrives. */
export function LandingQuestLoading() {
  return (
    <p className={styles.liveQuest} aria-hidden="true">
      &nbsp;
    </p>
  );
}

/** Site-wide public counts. */
export async function LandingFacts({ data }: Live) {
  const live = await data;
  if (!live || live.total === 0) return null;
  return (
    <p className={styles.heroFacts}>
      <span>{plural(live.total, 'public project')}</span>
      {live.openQuests > 0 ? <span>{openQuestCount(live.openQuests)}</span> : null}
    </p>
  );
}

function ProjectsSection({ title, busy, children }: { title: string; busy?: boolean; children: ReactNode }) {
  return (
    <section className={styles.projects} aria-labelledby="projects-title" aria-busy={busy}>
      <div className="td-wrap">
        <div className={styles.sectionHead}>
          <p className={styles.eyebrow}>Projects</p>
          <h2 id="projects-title" className={styles.h2}>
            {title}
          </h2>
        </div>
        {children}
      </div>
    </section>
  );
}

export function LandingProjectsLoading() {
  return (
    <ProjectsSection title="Roadmaps on Tanduna" busy>
      <p className={styles.srOnly} role="status">
        Loading projects
      </p>
      <div className={styles.loadingCards} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </ProjectsSection>
  );
}

/** The projects that moved last, with the same card as /projects. */
export async function LandingProjects({ data, signedIn }: Live & { signedIn: boolean }) {
  const live = await data;
  if (!live) {
    return (
      <ProjectsSection title="Projects are offline for a moment">
        <OfflineProjects />
      </ProjectsSection>
    );
  }
  if (live.total === 0) {
    return (
      <ProjectsSection title="The first roadmaps are on their way">
        <FirstSeat signedIn={signedIn} />
      </ProjectsSection>
    );
  }
  return (
    <ProjectsSection title="Roadmaps on Tanduna">
      <ProjectGrid entries={live.projects} now={Date.now()} showCaption />
      <p className={styles.bandFoot}>
        <Link href="/projects" className={styles.textLink}>
          {live.total > 1 ? `All ${live.total} projects` : 'All projects'}
          <Icon name="arrow-right" size={12} />
        </Link>
      </p>
    </ProjectsSection>
  );
}

/** Shown when live project data cannot be read: no counts, no invented projects. */
function OfflineProjects() {
  return (
    <div className={styles.emptyTicket} role="status">
      <div className={styles.emptyBody}>
        <p className={styles.ticketNo}>
          <span>Offline</span>
        </p>
        <p className={styles.emptyTitle}>Live projects are not loading right now.</p>
        <p className={styles.cardText}>Quests and project pages come back as soon as our database answers again.</p>
        <div className={styles.actions}>
          <Link href="/how-it-works" className={`${styles.btn} ${styles.btnInk}`}>
            How it works
          </Link>
          <Link href="/guide" className={`${styles.btn} ${styles.btnOutline}`}>
            Read the guide
          </Link>
        </div>
      </div>
      <div className={styles.emptyStub} aria-hidden="true">
        <span className={`${styles.stamp} ${styles.stampCobalt}`}>Delayed</span>
      </div>
    </div>
  );
}

/** While no project is public: an empty ticket that invites the first roadmap. */
function FirstSeat({ signedIn }: { signedIn: boolean }) {
  return (
    <div className={styles.emptyTicket}>
      <div className={styles.emptyBody}>
        <p className={styles.ticketNo}>
          <span>Seat 001</span>
        </p>
        <p className={styles.emptyTitle}>This spot is for the first public roadmap.</p>
        <p className={styles.cardText}>Connect a public GitHub repository you own or administer, write a few quests, and contributors’ agents can start on them.</p>
        <div className={styles.actions}>
          <Link href={signedIn ? '/app/projects/new' : '/start'} className={`${styles.btn} ${styles.btnInk}`}>
            {signedIn ? 'New project' : 'Publish your roadmap'}
          </Link>
          <Link href="/projects" className={`${styles.btn} ${styles.btnOutline}`}>
            Explore projects
          </Link>
        </div>
      </div>
      <div className={styles.emptyStub} aria-hidden="true">
        <span className={`${styles.stamp} ${styles.stampCobalt}`}>Open</span>
      </div>
    </div>
  );
}
