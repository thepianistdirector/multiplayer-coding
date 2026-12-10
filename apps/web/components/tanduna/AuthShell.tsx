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

/**
 * Chrome for the account screens: the mark and a way back at the top, one
 * centered column, and a short footer. No site navigation, no sidebar, no card
 * border, following the reference's login composition.
 */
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
          <Mark size={20} />
          <span>Tanduna</span>
          <BetaTag />
        </Link>
        <Link href="/explore" className={styles.topLink}>
          Explore projects
        </Link>
      </header>
      <main id="content" tabIndex={-1} className={styles.main}>
        <div className={wide ? styles.columnWide : styles.column}>
          <div className={styles.head}>
            <Mark size={36} className={styles.mark ?? 'td-mark'} />
            <h1 className={styles.title}>{title}</h1>
            {lede ? <p className={styles.lede}>{lede}</p> : null}
          </div>
          {children}
        </div>
      </main>
      <footer className={styles.foot}>
        {footer ?? (
          <p>
            Reading public projects needs no account. <Link href="/guide" className="td-link">Read the guide</Link>
          </p>
        )}
      </footer>
    </div>
  );
}
