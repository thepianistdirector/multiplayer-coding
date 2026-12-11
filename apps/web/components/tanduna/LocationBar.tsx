import Link from 'next/link';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Icon } from './Icon';

export type Crumb = { label: string; href?: string };

/** Number of rendered actions, looking through fragments so callers can pass `<>a b</>`. */
function countActions(node: ReactNode): number {
  return Children.toArray(node).reduce<number>((total, child) => {
    if (isValidElement(child) && child.type === Fragment) {
      const props = child.props as { children?: ReactNode };
      return total + countActions(props.children);
    }
    return total + 1;
  }, 0);
}

/**
 * Location bar above the main content. Left, where the
 * person is (breadcrumb); then passive metadata; right, the actions that belong
 * to this location only.
 *
 * Small screens: the bar is a static block. The current location keeps the
 * remaining width and truncates with an ellipsis; the direct parent stays as a
 * link (deeper ancestors are hidden below 640px). Passive metadata stays inline. A
 * single action stays inline; two or more actions move to their own row.
 */
export function Bar({
  crumbs,
  meta,
  actions,
  children,
  preview = false,
}: {
  crumbs: Crumb[];
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  /** In a product preview the trail is illustrative: no current-page claim, links stay real. */
  preview?: boolean;
}) {
  const last = crumbs.length - 1;
  const actionCount = actions ? countActions(actions) : 0;
  return (
    <section className="td-bar" aria-label={preview ? 'Example page context' : 'Page context'}>
      <nav aria-label={preview ? 'Preview location' : 'Breadcrumb'} className="td-bar-nav">
        <ol className="td-crumbs">
          {crumbs.map((crumb, index) => {
            const isLast = index === last;
            const ancestor = isLast ? undefined : index === last - 1 ? 'parent' : 'far';
            return (
              <li key={`${index}:${crumb.label}`} data-ancestor={ancestor}>
                {isLast ? (
                  <span className="td-crumb-current" aria-current={preview ? undefined : 'page'} title={crumb.label}>
                    {crumb.label}
                  </span>
                ) : crumb.href ? (
                  <Link href={crumb.href} title={crumb.label}>
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="td-crumb-static" title={crumb.label}>
                    {crumb.label}
                  </span>
                )}
                {isLast ? null : <Icon name="chevron-right" size={12} className="td-crumb-sep" />}
              </li>
            );
          })}
        </ol>
      </nav>
      {meta ? <div className="td-bar-meta">{meta}</div> : null}
      {children}
      {actionCount > 0 ? (
        <div className="td-bar-actions" data-count={actionCount > 1 ? 'many' : 'one'}>
          {actions}
        </div>
      ) : null}
    </section>
  );
}

/** View bar: filters and display controls for the list below. Only real controls go here. */
export function ViewBar({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="td-viewbar" aria-label="List filters">
      {label ? <span className="td-viewbar-label">{label}</span> : null}
      {children}
    </section>
  );
}

export type SegItem = { label: string; href: string; current: boolean; count?: number };

/** Segmented control made of links: one is current, the rest navigate. */
export function Seg({ label, items }: { label: string; items: SegItem[] }) {
  return (
    <nav aria-label={label} className="td-seg">
      {items.map((item) => (
        <Link key={item.href} href={item.href} className="td-seg-item" aria-current={item.current ? 'true' : undefined}>
          {item.label}
          {item.count !== undefined ? <span className="td-seg-count">{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** A page heading with optional tags, context and actions. */
export function ContentTitle({
  title,
  sub,
  tags,
  actions,
  count,
  id,
}: {
  title: ReactNode;
  sub?: ReactNode;
  tags?: ReactNode;
  actions?: ReactNode;
  count?: number;
  id?: string;
}) {
  return (
    <header className="td-title-row">
      <div className="min-w-0">
        {tags ? <div className="td-tags mb-2">{tags}</div> : null}
        <h1 id={id} className="td-title">
          {title}
          {count !== undefined ? <span className="td-group-count ml-2">{count}</span> : null}
        </h1>
        {sub ? <p className="td-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="td-bar-actions">{actions}</div> : null}
    </header>
  );
}

/**
 * A grouped list: compact header row with count and one optional link, then rows.
 * `flush` removes the top margin for the first group in a column.
 * `anchorTarget` marks the heading as the destination of an in-page link: it takes
 * programmatic focus (tabIndex -1) and keeps clear of the sticky chrome. Below md
 * the workspace stacks two sticky bars (mobile bar 0–52px, section strip 52–115px),
 * so the margin is 9rem there; from md the single 64px header needs 5rem. Native
 * behaviour only; default off leaves every other group as it was.
 */
export function Group({
  id,
  title,
  count,
  href,
  hrefLabel,
  flush = false,
  anchorTarget = false,
  children,
}: {
  id: string;
  title: string;
  count?: string | number;
  href?: string;
  hrefLabel?: string;
  flush?: boolean;
  anchorTarget?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={flush ? 'td-group !mt-0' : 'td-group'} aria-labelledby={id}>
      <div className="td-group-head">
        {anchorTarget ? (
          <h2 id={id} tabIndex={-1} className="scroll-mt-36 md:scroll-mt-20">
            {title}
          </h2>
        ) : (
          <h2 id={id}>{title}</h2>
        )}
        {count !== undefined ? <span className="td-group-count">{count}</span> : null}
        {href && hrefLabel ? <Link href={href}>{hrefLabel}</Link> : null}
      </div>
      {children}
    </section>
  );
}
