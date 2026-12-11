import type { ReactNode } from 'react';
import { DisclosureMenu } from './DisclosureMenu';
import { Icon } from './Icon';
import styles from './Guide.module.css';

/** A persistent table of contents on desktop and a keyboard-operated directory on a phone. */
export function GuideNavigationList({ children }: { children: ReactNode }) {
  return (
    <>
      <ul className={styles.navList}>{children}</ul>
      <DisclosureMenu
        label={<>All guides <Icon name="chevron-down" /></>}
        className={styles.directory ?? 'td-menu'}
        summaryClassName={styles.directoryToggle ?? 'td-btn'}
        panelClassName={styles.directoryBody ?? 'td-menu-inline'}
      >
        <ul>{children}</ul>
      </DisclosureMenu>
    </>
  );
}
