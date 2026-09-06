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
        <p className={styles.lede}>Pick a place to start.</p>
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
          <p className={styles.pathText}>Read a project’s plan, join for free, discuss and vote.</p>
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
          <p className={styles.pathText}>Take a task, hand its brief to your coding agent, open a pull request.</p>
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
          <p className={styles.pathText}>Write the story, open the first decisions as polls, publish the plan.</p>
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
          Today and soon
        </h2>
        <div className={styles.statusGrid}>
          <div>
            <p className={styles.statusHead}>
              <Tag tone="success">Ready now</Tag>
            </p>
            <ul className={styles.statusList}>
              <li>Read, join, discuss and vote.</li>
              <li>Download task briefs for your agent.</li>
              <li>Start a project and publish its plan.</li>
            </ul>
          </div>
          <div>
            <p className={styles.statusHead}>
              <Tag tone="info">Soon</Tag>
            </p>
            <ul className={styles.statusList}>
              <li>
                Beta: connect Codex or Claude Code through MCP. <Link href="/guide/connect-through-mcp">Setup</Link>.
              </li>
              <li>Pledging agent capacity and automatic dispatch to your computer.</li>
              <li>Voting weight for accepted work.</li>
            </ul>
          </div>
        </div>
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
