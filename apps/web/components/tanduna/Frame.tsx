'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Mark } from '../Mark';
import { AccountAction } from './AccountAction';
import { Brand } from './Brand';
import { DisclosureMenu } from './DisclosureMenu';
import { Icon, type IconName } from './Icon';
import { NavLink } from './NavLink';

export type Viewer = { displayName: string; username: string; reviewCount?: number } | null;

/** The product is a public beta; the label states that beside the brand and never acts as a control. */
export function BetaTag() {
  return (
    <span className="td-beta" title="Tanduna is in public beta">
      Beta
    </span>
  );
}

function ReviewLabel({ count }: { count: number | undefined }) {
  if (!count) return <>Review</>;
  return (
    <>
      Review
      <span className="td-review-count" aria-hidden="true">{count > 999 ? '999+' : count}</span>
      <span className="sr-only">{` ${count} pull ${count === 1 ? 'request' : 'requests'} awaiting review`}</span>
    </>
  );
}

type Destination = { href: string; label: ReactNode; icon: IconName; exact?: boolean; also?: readonly string[] };

const QUESTS: Destination = { href: '/quests?open=1', label: 'Quests', icon: 'list', also: ['/quests'] };
const PROJECTS: Destination = { href: '/projects', label: 'Projects', icon: 'compass' };
const DOCS: Destination = { href: '/docs', label: 'Docs', icon: 'info' };
const PITCH: Destination[] = [
  { href: '/how-it-works', label: 'How it works', icon: 'bolt' },
  { href: '/start', label: 'Publish your roadmap', icon: 'compose' },
];

/** The top bar's destinations: your own work first when signed in, the pitch pages for a visitor. */
function destinations(viewer: Viewer): Destination[] {
  if (!viewer) return [QUESTS, PROJECTS, ...PITCH, DOCS];
  return [
    { href: '/me', label: 'Home', icon: 'home', exact: true },
    { href: '/review', label: <ReviewLabel count={viewer.reviewCount} />, icon: 'pull' },
    { href: '/me/inbox', label: 'Inbox', icon: 'inbox' },
    QUESTS,
    PROJECTS,
    DOCS,
  ];
}

/** The same destinations in the small-screen menu, plus what the bar has no room for there. */
function MenuLinks({ viewer }: { viewer: Viewer }) {
  const rest: Destination[] = viewer
    ? [{ href: '/new', label: 'New project', icon: 'plus' }, ...PITCH]
    : [
        { href: '/auth/sign-in', label: 'Sign in', icon: 'arrow-right' },
        { href: '/auth/sign-up', label: 'Create account', icon: 'plus' },
      ];
  return (
    <nav aria-label="Site" className="td-nav">
      {[...destinations(viewer), ...rest].map((item) => (
        <NavLink key={item.href} href={item.href} also={item.also ?? []} exact={item.exact ?? false} className="td-nav-link">
          <Icon name={item.icon} />
          <span className="td-nav-label">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/**
 * The one top bar. Below 1024px the destinations move into the menu, and below 1200px
 * the menu also carries your profile; the account action stays visible.
 */
function TopBar({ viewer }: { viewer: Viewer }) {
  return (
    <header className="td-sitenav">
      <div className="td-wrap td-sitenav-inner !gap-3 md:!gap-5">
        <Brand href="/" />
        <BetaTag />
        <nav aria-label="Primary" className="td-sitenav-links">
          {destinations(viewer).map((item) => (
            <NavLink key={item.href} href={item.href} also={item.also ?? []} exact={item.exact ?? false} className="td-sitelink">
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="td-sitenav-right">
          {viewer ? (
            <>
              <Link
                href={`/u/${viewer.username}`}
                className="td-sitenav-user"
                title={`Signed in as ${viewer.displayName}`}
                aria-label={`Your profile, @${viewer.username}`}
              >
                @{viewer.username}
              </Link>
              <Link href="/new" className="td-btn td-btn-hero td-sitenav-btn">
                New project
              </Link>
            </>
          ) : (
            <Link href="/auth/sign-up" className="td-btn td-btn-hero td-sitenav-btn">
              Join free
            </Link>
          )}
          <AccountAction signedIn={viewer !== null} />
          <DisclosureMenu
            label={<Icon name="menu" />}
            summaryAriaLabel="Menu"
            className="td-menu min-[1200px]:hidden"
            summaryClassName="td-iconbtn"
          >
            {viewer ? (
              <Link href={`/u/${viewer.username}`} className="td-nav-link">
                <Icon name="users" />
                <span className="td-nav-label">Signed in as @{viewer.username}</span>
              </Link>
            ) : null}
            <MenuLinks viewer={viewer} />
          </DisclosureMenu>
        </div>
      </div>
    </header>
  );
}

/**
 * Public pages: the top bar and an optional `subnav` (the project's sections) over a
 * full-width page, closed by the shared footer. `footer={false}` keeps signed-in
 * management pages (project creation, onboarding) free of it.
 */
export function SiteFrame({
  viewer,
  subnav,
  children,
  footer = true,
}: {
  viewer: Viewer;
  subnav?: ReactNode;
  children: ReactNode;
  footer?: boolean;
}) {
  // With the footer, a column at least one screen tall, so the footer sits at the bottom of short pages.
  // Management pages have no footer and stay content-height, so nothing after them is pushed down.
  return (
    <div className={footer ? 'flex min-h-dvh flex-col' : 'flex flex-col'}>
      <a className="td-skip" href="#content">
        Skip to content
      </a>
      <TopBar viewer={viewer} />
      {subnav}
      <div id="content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
        {children}
      </div>
      {footer ? <SiteFooter viewer={viewer} /> : null}
    </div>
  );
}

/** Shared footer of the marketing pages: brand, one line, the public routes in three groups and the account door. */
export function SiteFooter({ viewer }: { viewer: Viewer }) {
  return (
    <footer className="td-footer">
      <div className="td-wrap td-footer-grid">
        <div className="td-footer-brand">
          <p className="td-footer-mark">
            <Mark size={22} />
            <span>Tanduna</span>
          </p>
          <p>Agents welcome. Slop isn’t.</p>
          <p>
            © 2026 Tanduna · Public beta ·{' '}
            <a href="https://github.com/thepianistdirector/multiplayer-coding" rel="noopener noreferrer" className="underline underline-offset-2">
              Tanduna code: MIT, on GitHub
            </a>
          </p>
        </div>
        <nav aria-label="Footer" className="td-footer-links">
          <div className="td-footer-group">
            <p className="td-footer-head">Contribute</p>
            <Link href="/quests?open=1">Quests</Link>
            <Link href="/projects">Projects</Link>
            <Link href="/how-it-works">How it works</Link>
          </div>
          <div className="td-footer-group">
            <p className="td-footer-head">Maintain</p>
            <Link href="/start">Publish your roadmap</Link>
            <Link href="/docs">Docs</Link>
          </div>
          <div className="td-footer-group">
            <p className="td-footer-head">Account</p>
            {viewer ? (
              <Link href="/me">Home</Link>
            ) : (
              <>
                <Link href="/auth/sign-in">Sign in</Link>
                <Link href="/auth/sign-up">Create account</Link>
              </>
            )}
            {/* Direct contact: a plain external link. No email or feedback form yet; neither is configured. */}
            <a href="https://x.com/CrazyUtopian" rel="me noopener noreferrer" aria-label="Tanduna on X">
              X
            </a>
          </div>
        </nav>
      </div>
    </footer>
  );
}

/**
 * Signed-in work pages: the same top bar, then an optional `subnav` (which project you are
 * in and its sections), then one centred sheet. Pages render their own location bar as the
 * sheet's first child.
 */
export function AppFrame({ viewer, subnav, children }: { viewer: Viewer; subnav?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a className="td-skip" href="#content">
        Skip to content
      </a>
      <TopBar viewer={viewer} />
      {subnav}
      <div id="content" tabIndex={-1} className="td-panel">
        {children}
      </div>
    </div>
  );
}
