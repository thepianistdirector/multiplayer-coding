'use client';

import Link from 'next/link';
import { SiteFooter, SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Marketing.module.css';

/**
 * Plans, neutral until Lucas picks the subscription provider and the Pro price
 * (rethink 2026-12-06): open source is free forever; Pro and Teams are announced
 * without a price or checkout. Private projects stay free during beta, as before.
 * Backers give inference, never money, so nothing here charges a contributor.
 */
export function Pricing({ viewer }: { viewer: Viewer }) {
  const start = viewer ? '/app/projects/new' : '/auth/sign-up';
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className="td-wrap">
            <p className={styles.kicker}>Pricing</p>
            <h1 className={styles.title}>Open source is free. Always.</h1>
            <p className={styles.lede}>
              Joining, voting, building and reviewing never cost anything. Pro and Teams are coming; nothing is charged
              until they launch with a published price.
            </p>
          </div>
        </header>

        <section className={styles.section} aria-label="Plans">
          <div className="td-wrap">
            <ul className={styles.plans}>
              <li className={`${styles.plan} ${styles.planLead}`}>
                <p className={styles.planName}>Open source</p>
                <p className={styles.planPrice}>Free</p>
                <p className={styles.planDetail}>For every public open-source project. Forever.</p>
                <ul className={styles.planList}>
                  <li>Unlimited projects, quests and contributors</li>
                  <li>Polls, briefs and MCP access</li>
                  <li>Private projects free during beta</li>
                </ul>
                <div className={styles.actions}>
                  <Link href={start} className="td-btn td-btn-hero">
                    {viewer ? 'New project' : 'Create account'}
                  </Link>
                </div>
              </li>
              <li className={styles.plan}>
                <p className={styles.planName}>
                  Pro and Teams <Tag tone="info">Coming</Tag>
                </p>
                <p className={styles.planPrice}>Soon</p>
                <p className={styles.planDetail}>For builders and companies who want more from Tanduna.</p>
                <ul className={styles.planList}>
                  <li>Price announced before anything is charged</li>
                  <li>Open source stays free</li>
                </ul>
              </li>
            </ul>
            <ul className={styles.notes}>
              <li>Backers give inference, never money. Contributors are never charged.</li>
              <li>No Tanduna fees during beta.</li>
            </ul>
          </div>
        </section>

        <section className={styles.cta}>
          <div className="td-wrap">
            <div className={styles.ctaInner}>
              <h2 className={styles.h2}>Ready to publish a plan?</h2>
              <div className={styles.actions}>
                <Link href="/start" className="td-btn td-btn-hero">
                  Publish your roadmap
                </Link>
                <Link href="/how-it-works" className="td-btn td-btn-ghost td-btn-lg">
                  How it works
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter viewer={viewer} />
    </SiteFrame>
  );
}
