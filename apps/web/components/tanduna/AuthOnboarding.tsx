import Link from 'next/link';
import { Icon } from './Icon';
import { plural } from './labels';
import styles from './AuthOnboarding.module.css';

const PATHS = [
  {
    icon: 'bolt',
    title: 'Take a quest',
    body: 'Choose a change, read the brief and claim it before you start work with your agent.',
    href: '/quests?open=1',
    action: 'Find a ready quest',
    guide: '/docs/work-with-your-agent',
    help: 'How to contribute',
  },
  {
    icon: 'compass',
    title: 'Join a project',
    body: 'Explore public roadmaps and find a project you’d like to build with. Joining is free.',
    href: '/projects',
    action: 'Explore projects',
    guide: '/docs/support-a-project',
    help: 'How membership works',
  },
  {
    icon: 'compose',
    title: 'Start a project',
    body: 'Choose a GitHub repository, describe the project and publish your first quest.',
    href: '/new',
    action: 'New project',
    guide: '/docs/start-a-project',
    help: 'What a project needs',
  },
] as const;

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
        <div>
          <h1>Welcome, {displayName}.</h1>
          <p><b>@{username}</b>{projectCount > 0 ? ` · ${plural(projectCount, 'project')}` : ''}</p>
        </div>
      </header>
      <ol className={styles.paths}>
        {PATHS.map((path, index) => (
          <li key={path.href} className={styles.path}>
            <span className={styles.icon}><Icon name={path.icon} size={20} /></span>
            <h2>{path.title}</h2>
            <p>{path.body}</p>
            <Link href={path.href} className={index === 0 ? 'td-btn td-btn-primary' : 'td-btn'}>
              {path.action} <Icon name="arrow-right" size={14} />
            </Link>
            <Link className="td-link" href={path.guide}>{path.help}</Link>
          </li>
        ))}
      </ol>
      <section className={styles.setup} aria-labelledby="setup-title">
        <div>
          <h2 id="setup-title">Connect your coding agent</h2>
          <p>Download a brief from a quest, or let Codex or Claude Code read it through MCP (beta).</p>
        </div>
        <div className="td-form-actions">
          <Link href="/docs/connect-through-mcp" className="td-btn">Set up MCP</Link>
          <Link href="/docs" className="td-btn td-btn-ghost">Read the docs</Link>
        </div>
      </section>
      <div className={styles.home}><Link href="/me" className="td-link">Go to your home <Icon name="arrow-right" /></Link></div>
    </main>
  );
}
