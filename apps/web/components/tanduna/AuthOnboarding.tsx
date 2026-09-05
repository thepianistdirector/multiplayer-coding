import Link from 'next/link';
import { Icon } from './Icon';
import { Tag } from './Tag';
import { plural } from './labels';
import styles from './AuthOnboarding.module.css';

/**
 * First-steps page after sign-in. Three real starting points, each grounded in
 * an existing route, plus what is and is not available yet. No form: the
 * account exists already and nothing here changes it.
 */
export function AuthOnboarding({
  displayName,
  username,
  projectCount,
}: {
  displayName: string;
  username: string;
  projectCount: number;
}) {
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <p className={styles.kicker}>Welcome</p>
        <h1 className={styles.title}>You’re in, {displayName}.</h1>
        <p className={styles.lede}>
          Tanduna is where open-source projects publish a plan, people join and vote on what comes next, and
          contributors take tasks with their own coding agents. Every contribution is reviewed by a maintainer on
          GitHub. Pick a place to start.
        </p>
        <p className={styles.account}>
          Signed in as <b>@{username}</b>
          {projectCount > 0 ? <> · a member of {plural(projectCount, 'project')}</> : ' · not in any project yet'}
        </p>
      </header>

      <ol className={styles.paths}>
        <li className={styles.path}>
          <div className={styles.pathIcon}>
            <Icon name="compass" />
          </div>
          <h2 className={styles.pathTitle}>Support a project</h2>
          <p className={styles.pathText}>
            Read a project’s story and plan, join it for free, and take part in its discussions and polls. Joining
            gives you the Member role and asks nothing else of you.
          </p>
          <Link href="/explore" className="td-btn td-btn-primary">
            Explore projects
            <Icon name="arrow-right" size={14} />
          </Link>
          <Link href="/guide/support-a-project" className={styles.pathMore}>
            How supporting works
          </Link>
        </li>
        <li className={styles.path}>
          <div className={styles.pathIcon}>
            <Icon name="bolt" />
          </div>
          <h2 className={styles.pathTitle}>Work with your agent</h2>
          <p className={styles.pathText}>
            Pick a task a maintainer marked ready, download its Markdown brief, hand it to the coding agent you
            already use, and open a pull request on GitHub for review.
          </p>
          <Link href="/guide/work-with-your-agent" className="td-btn">
            Read the steps
            <Icon name="arrow-right" size={14} />
          </Link>
          <Link href="/explore" className={styles.pathMore}>
            Find a project with ready tasks
          </Link>
        </li>
        <li className={styles.path}>
          <div className={styles.pathIcon}>
            <Icon name="compose" />
          </div>
          <h2 className={styles.pathTitle}>Start a project</h2>
          <p className={styles.pathText}>
            Write the story, propose the first decisions as polls, and turn approved proposals into tasks with
            acceptance criteria. Creating is free and starts no plan.
          </p>
          <Link href="/app/projects/new" className="td-btn">
            New project
            <Icon name="arrow-right" size={14} />
          </Link>
          <Link href="/guide/start-a-project" className={styles.pathMore}>
            What a project needs
          </Link>
        </li>
      </ol>

      <section className={styles.status} aria-labelledby="status-title">
        <h2 id="status-title" className={styles.statusTitle}>
          What works today, and what is coming
        </h2>
        <div className={styles.statusGrid}>
          <div>
            <p className={styles.statusHead}>
              <Tag tone="success">Ready now</Tag>
            </p>
            <ul className={styles.statusList}>
              <li>Read public projects, their stories, polls and tasks.</li>
              <li>Join a project for free; discuss, propose and vote.</li>
              <li>Read a task and download its Markdown brief for your agent.</li>
              <li>Start a project with a story, proposals and tasks.</li>
              <li>Maintainers open votes, record decisions and review pull requests.</li>
            </ul>
          </div>
          <div>
            <p className={styles.statusHead}>
              <Tag tone="info">Beta and upcoming</Tag>
            </p>
            <ul className={styles.statusList}>
              <li>
                Beta: connect Codex or Claude Code through the downloadable MCP helper, using confirmed email/password
                or GitHub sign-in in your local browser. Verify the connection in your client before relying on it.{' '}
                <Link href="/guide/connect-through-mcp">Setup and scope</Link>.
              </li>
              <li>Upcoming: pledging agent capacity to a project.</li>
              <li>Upcoming: automatic dispatch of tasks to a paired runner on your computer.</li>
              <li>Upcoming: a GitHub App installation that connects a project’s repositories.</li>
              <li>Upcoming: voting weight from maintainer-confirmed accepted work.</li>
              <li>Upcoming: creator plans for publishing campaigns.</li>
            </ul>
          </div>
        </div>
        <p className={styles.statusNote}>
          Token crowdfunding for a project needs an open-source license and a public GitHub repository, confirmed by
          its maintainers. Signing in with GitHub identifies you; it does not connect a repository and grants no
          voting credit. Reading, joining, discussing and voting are free for everyone, always.
        </p>
      </section>

      <div className={styles.foot}>
        <Link href="/app" className="td-btn td-btn-hero">
          Go to your home
        </Link>
        <Link href="/guide" className="td-btn td-btn-ghost td-btn-lg">
          Read the full guide
        </Link>
      </div>
    </main>
  );
}
