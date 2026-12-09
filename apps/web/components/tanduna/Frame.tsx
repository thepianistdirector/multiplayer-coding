'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Mark } from '../Mark';
import { AccountAction } from './AccountAction';
import { Brand } from './Brand';
import { DisclosureMenu } from './DisclosureMenu';
import { Icon } from './Icon';
import { NavLink } from './NavLink';

export type Viewer = { displayName: string; username: string } | null;

/** The product is a public beta; the label states that beside the brand and never acts as a control. */
export function BetaTag() {
  return (
    <span className="td-beta" title="Tanduna is in public beta">
      Beta
    </span>
  );
}

/** Site-wide links for the small-screen menu of the marketing chrome. */
export function GlobalLinks({ viewer }: { viewer: Viewer }) {
  return (
    <nav aria-label="Site" className="td-nav">
      {viewer ? (
        <NavLink href="/app" exact className="td-nav-link">
          <Icon name="home" />
          <span className="td-nav-label">Home</span>
        </NavLink>
      ) : null}
      <NavLink href="/explore" className="td-nav-link">
        <Icon name="compass" />
        <span className="td-nav-label">Explore</span>
      </NavLink>
      <NavLink href="/quests" className="td-nav-link">
        <Icon name="list" />
        <span className="td-nav-label">Quests</span>
      </NavLink>
      <NavLink href="/how-it-works" className="td-nav-link">
        <Icon name="bolt" />
        <span className="td-nav-label">How it works</span>
      </NavLink>
      <NavLink href="/start" className="td-nav-link">
        <Icon name="compose" />
        <span className="td-nav-label">Publish your roadmap</span>
      </NavLink>
      <NavLink href="/docs" className="td-nav-link">
        <Icon name="info" />
        <span className="td-nav-label">Docs</span>
      </NavLink>
      {viewer ? (
        <>
          <NavLink href="/app/inbox" className="td-nav-link">
            <Icon name="inbox" />
            <span className="td-nav-label">Inbox</span>
          </NavLink>
          <NavLink href="/app/quests" className="td-nav-link">
            <Icon name="flag" />
            <span className="td-nav-label">My quests</span>
          </NavLink>
          <NavLink href="/app/runners" className="td-nav-link">
            <Icon name="runner" />
            <span className="td-nav-label">Runners</span>
          </NavLink>
        </>
      ) : (
        <>
          <Link href="/auth/sign-in" className="td-nav-link">
            <Icon name="arrow-right" />
            <span className="td-nav-label">Sign in</span>
          </Link>
          <Link href="/auth/sign-up" className="td-nav-link">
            <Icon name="plus" />
            <span className="td-nav-label">Create account</span>
          </Link>
        </>
      )}
    </nav>
  );
}

/**
 * Top row of every workspace sidebar: brand, search (discovery) and the one
 * creation action that belongs to the current context. A sidebar that already
 * lists Explore as a row passes `explore={false}` to avoid the duplicate icon;
 * app-wide callers keep the default.
 */
export function SidebarHeader({
  viewer,
  create,
  explore = true,
}: {
  viewer: Viewer;
  create?: { href: string; label: string } | undefined;
  explore?: boolean;
}) {
  return (
    <>
    <div className="td-sidebar-head" data-actions={Number(explore) + Number(Boolean(create))}>
      <Link href="/" className="td-ws">
        <Mark size={18} />
        <span>Tanduna</span>
        <BetaTag />
      </Link>
      {explore ? (
        <Link href="/explore" className="td-iconbtn" aria-label="Explore projects" title="Explore projects">
          <Icon name="search" />
        </Link>
      ) : null}
      {create ? (
        <Link href={create.href} className="td-iconbtn td-iconbtn-raised" aria-label={create.label} title={create.label}>
          <Icon name="compose" />
        </Link>
      ) : null}
    </div>
      <div className="mb-3 flex min-w-0 items-center justify-between gap-2 px-2">
        {viewer ? (
          <Link
            href={`/u/${viewer.username}`}
            className="td-sidebar-user"
            title={`Signed in as ${viewer.displayName}`}
          >
            <span className="td-sidebar-user-name">{viewer.displayName}</span>
            <span className="td-sidebar-user-handle">@{viewer.username}</span>
          </Link>
        ) : (
          <span className="text-[12px] text-[var(--text-secondary)]">Your account</span>
        )}
        <AccountAction signedIn={viewer !== null} />
      </div>
    </>
  );
}

/**
 * Marketing and discovery chrome: a quiet 64px top navigation over a full-width
 * page, closed by the shared footer. Used by the landing, Explore and the public
 * project page. Explore, Jams and the guide sit left; sign-in and account creation
 * (or the workspace) right.
 * Below 1024px discovery links move into the menu; the account action stays visible.
 */
/**
 * `footer={false}` keeps signed-in management pages (organization settings, project
 * creation, onboarding) free of the marketing footer.
 */
export function SiteFrame({
  viewer,
  children,
  footer = true,
}: {
  viewer: Viewer;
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
      <header className="td-sitenav">
        <div className="td-wrap td-sitenav-inner !gap-3 md:!gap-5">
          <Brand href="/" />
          <BetaTag />
          <nav aria-label="Primary" className="td-sitenav-links">
            <NavLink href="/quests" className="td-sitelink">
              Quests
            </NavLink>
            <NavLink href="/explore" className="td-sitelink">
              Projects
            </NavLink>
            <NavLink href="/how-it-works" className="td-sitelink">
              How it works
            </NavLink>
            <NavLink href="/start" className="td-sitelink">
              Publish your roadmap
            </NavLink>
            <NavLink href="/docs" className="td-sitelink">
              Docs
            </NavLink>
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
                <Link href="/app" className="td-btn td-btn-hero td-sitenav-btn">
                  Open workspace
                </Link>
              </>
            ) : (
              <>
                <Link href="/auth/sign-up" className="td-btn td-btn-hero td-sitenav-btn">
                  Join free
                </Link>
              </>
            )}
            <AccountAction signedIn={viewer !== null} />
            <DisclosureMenu
              label={<Icon name="menu" />}
              summaryAriaLabel="Menu"
              className="td-menu lg:hidden"
              summaryClassName="td-iconbtn"
            >
              {viewer ? <p className="td-nav-empty">Signed in as @{viewer.username}</p> : null}
              <GlobalLinks viewer={viewer} />
            </DisclosureMenu>
          </div>
        </div>
      </header>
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
            <a href="https://github.com/thepianistdirector/multiplayer-coding" rel="noopener noreferrer">
              Tanduna code: MIT, on GitHub
            </a>
          </p>
        </div>
        <nav aria-label="Footer" className="td-footer-links">
          <div className="td-footer-group">
            <p className="td-footer-head">Contribute</p>
            <Link href="/quests">Quests</Link>
            <Link href="/explore">Explore</Link>
            <Link href="/how-it-works">How it works</Link>
          </div>
          <div className="td-footer-group">
            <p className="td-footer-head">Maintain</p>
            <Link href="/start">Publish your roadmap</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/docs">Docs</Link>
          </div>
          <div className="td-footer-group">
            <p className="td-footer-head">Account</p>
            {viewer ? (
              <Link href="/app">Home</Link>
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
 * Workspace chrome: a stable 220px sidebar on the app canvas and a rounded content
 * panel beside it. Pages render their own location bar as the panel's first child.
 * Below 768px the sidebar content moves into a menu on a compact top strip, and an
 * optional `subnav` (the project's sections) stays visible under that strip.
 */
export function AppFrame({
  viewer,
  sidebar,
  menu,
  subnav,
  children,
}: {
  viewer: Viewer;
  sidebar: ReactNode;
  menu?: ReactNode;
  subnav?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <a className="td-skip" href="#content">
        Skip to content
      </a>
      <div className="td-app" data-sidebar="true">
        <aside className="td-sidebar hidden md:flex" aria-label="Navigation">
          {sidebar}
        </aside>
        <div className="min-w-0">
          <div className="td-mobilebar">
            <Link href="/" className="td-ws">
              <Mark size={18} />
              <span>Tanduna</span>
              <BetaTag />
            </Link>
            <AccountAction signedIn={viewer !== null} />
            <DisclosureMenu
              label={<Icon name="menu" />}
              summaryAriaLabel="Menu"
              className="td-menu"
              summaryClassName="td-iconbtn"
            >
              {viewer ? <p className="td-nav-empty">Signed in as @{viewer.username}</p> : null}
              {menu ?? sidebar}
            </DisclosureMenu>
          </div>
          {subnav}
          <div id="content" tabIndex={-1} className="td-panel">
            {children}
          </div>
        </div>
      </div>
    </>
  );
}

/** Compatibility entry point: with a sidebar it is the workspace, without one the site. */
export function Frame({
  viewer,
  sidebar,
  menu,
  children,
}: {
  viewer: Viewer;
  sidebar?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
}) {
  if (!sidebar) return <SiteFrame viewer={viewer}>{children}</SiteFrame>;
  return (
    <AppFrame viewer={viewer} sidebar={sidebar} menu={menu}>
      {children}
    </AppFrame>
  );
}
