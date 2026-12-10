import Link from 'next/link';
import { GuideNavigationList } from './GuideNavigationList';
import type { ReactNode } from 'react';
import { SiteFrame, type Viewer } from './Frame';
import { GUIDE_SECTIONS, guideHref } from './GuideContent';
import { Icon } from './Icon';
import { NavLink } from './NavLink';
import styles from './Guide.module.css';

/**
 * Public guide chrome: the site navigation above, a compact section list to the
 * left on wide screens (a scrolling strip above the content on small ones), and
 * one reading column. Reference: the compact grouped sidebar of the selected
 * product, kept to text rows and one icon each.
 */
export function GuideFrame({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  return (
    <SiteFrame viewer={viewer}>
      <div className={styles.page}>
        <nav aria-label="Guide sections" className={styles.nav}>
          <p className={styles.navCaption}>Guide</p>
          <GuideNavigationList className={styles.navList ?? ''}>
            <li>
              <NavLink href="/guide" exact className={styles.navLink ?? ''}>
                <Icon name="home" size={14} />
                <span>Overview</span>
              </NavLink>
            </li>
            {GUIDE_SECTIONS.map((section) => (
              <li key={section.slug}>
                <NavLink href={guideHref(section.slug)} className={styles.navLink ?? ''}>
                  <Icon name={section.icon} size={14} />
                  <span>{section.title}</span>
                </NavLink>
              </li>
            ))}
          </GuideNavigationList>
          <div className={styles.navFoot}>
            <Link href="/projects" className={styles.navFootLink}>
              Explore projects
              <Icon name="arrow-right" size={12} />
            </Link>
          </div>
        </nav>
        <main className={styles.main}>{children}</main>
      </div>
    </SiteFrame>
  );
}
