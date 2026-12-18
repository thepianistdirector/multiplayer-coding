import Link from 'next/link';
import type { ReactNode } from 'react';
import { Mark } from '../Mark';
import type { AuthMode } from './AuthContract';
import { BetaTag } from './Frame';
import styles from './AuthShell.module.css';

/**
 * Which sign-in this server runs. Mirrors the config package's parsing:
 * anything other than `clerk` is the local review mode with seeded accounts.
 */
export function readAuthMode(env: NodeJS.ProcessEnv = process.env): AuthMode {
  return env.AUTH_MODE === 'clerk' ? 'clerk' : 'local';
}

/** The caller has already restricted next to safe, read-only Tanduna routes. */
export function accountContext(next: string | null, joining = false) {
  if (next === '/new') return { title: 'Start a project', lede: 'Next, choose a GitHub repository you own or administer.' };
  if (next && /^\/projects\/[^/]+\/(quests|tasks)\//.test(next)) {
    return {
      title: 'Continue to your quest',
      lede: <>You’ll return to the quest page. Signing in does not reserve it. <Link href={next} prefetch={false}>Back to the quest</Link></>,
    };
  }
  if (next && /^\/projects\/[^/]+\/settings$/.test(next)) {
    return { title: 'Open project settings', lede: 'Opening these settings requires permission to manage the project.' };
  }
  if (next === '/me/settings') {
    return { title: 'Open profile settings', lede: 'Your profile and your GitHub link open after you sign in.' };
  }
  if (next === '/review') {
    return { title: 'Open your review queue', lede: 'Pull requests that passed the Gauntlet in your projects open after you sign in.' };
  }
  if (next) {
    return {
      title: 'Continue to the project',
      lede: <>You can join from the project page after signing in. <Link href={next} prefetch={false}>Back to the project</Link></>,
    };
  }
  return joining
    ? { title: 'Join Tanduna', lede: 'Claim quests, work with your agent or publish a roadmap.' }
    : { title: 'Your work on Tanduna', lede: 'Return to your quests, pull requests and inbox.' };
}

/** Keep the provider, sign-in and account recovery screens in a single reading column. */
export function AuthShell({
  title,
  lede,
  children,
  footer,
  wide = false,
}: {
  title: string;
  lede?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={styles.page}>
      <a className="td-skip" href="#content">
        Skip to content
      </a>
      <header className={styles.top}>
        <Link href="/" className="td-brand">
          <Mark size={28} />
          <span>Tanduna</span>
          <BetaTag />
        </Link>
        <Link href="/projects" className={styles.topLink}>
          Explore projects
        </Link>
      </header>
      <main id="content" tabIndex={-1} className={styles.main}>
        <div className={wide ? styles.columnWide : styles.column}>
          <div className={styles.head}>
            <h1 className={styles.title}>{title}</h1>
            {lede ? <p className={styles.lede}>{lede}</p> : null}
          </div>
          {children}
        </div>
      </main>
      <footer className={styles.foot}>
        {footer ?? (
          <p>
            Reading public projects needs no account. <Link href="/docs">Read the docs</Link>
          </p>
        )}
      </footer>
    </div>
  );
}
