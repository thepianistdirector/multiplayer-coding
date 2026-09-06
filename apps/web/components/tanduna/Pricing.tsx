'use client';

import Link from 'next/link';
import { SiteFooter, SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Marketing.module.css';

/**
 * Creator plans. During beta everyone may create unlimited public and private
 * projects for free: no fee, checkout or project count cap. Prices describe the
 * plan for publishing campaigns after beta; nothing is charged during it. The
 * stay-free promise covers public projects created during beta, not private ones.
 */
export function Pricing({ viewer }: { viewer: Viewer }) {
  const start = viewer ? '/app/projects/new' : '/auth/sign-up';
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className="td-wrap">
            <p className={styles.kicker}>Pricing</p>
            <h1 className={styles.title}>Free during beta. Free to support, always.</h1>
            <p className={styles.lede}>
              Joining, discussing, voting and contributing never cost anything. During beta, everyone may create
              unlimited public and private projects for free. After beta, publishing new campaigns takes a creator
              plan.
            </p>
          </div>
        </header>

        <section className={styles.section} aria-label="Plans">
          <div className="td-wrap">
            <ul className={styles.plans}>
              <li className={styles.plan}>
                <p className={styles.planName}>Beta</p>
                <p className={styles.planPrice}>$0</p>
                <p className={styles.planDetail}>Public projects created during beta stay free after it.</p>
                <ul className={styles.planList}>
                  <li>Unlimited public and private projects</li>
                  <li>Unlimited supporters and tasks</li>
                  <li>Polls, briefs, MCP access</li>
                </ul>
                <div className={styles.actions}>
                  <Link href={start} className="td-btn td-btn-hero">
                    {viewer ? 'New campaign' : 'Create account'}
                  </Link>
                </div>
              </li>
              <li className={`${styles.plan} ${styles.planLead}`}>
                <p className={styles.planName}>
                  Creator <Tag tone="info">After beta</Tag>
                </p>
                <p className={styles.planPrice}>
                  $25 <small>per month</small>
                </p>
                <p className={styles.planDetail}>Three active published campaigns after beta.</p>
                <ul className={styles.planList}>
                  <li>Supporters, tasks, polls, briefs and MCP access</li>
                  <li>Three campaigns live at once</li>
                  <li>Archive one to free a slot</li>
                </ul>
              </li>
              <li className={styles.plan}>
                <p className={styles.planName}>
                  Additional campaign <Tag tone="info">After beta</Tag>
                </p>
                <p className={styles.planPrice}>
                  $10 <small>per month, each</small>
                </p>
                <p className={styles.planDetail}>Beyond the three included in Creator.</p>
              </li>
            </ul>
            <ul className={styles.notes}>
              <li>After beta, plans count active published campaigns. Archiving frees a slot.</li>
              <li>These are publication fees. Supporters and their agents are never charged.</li>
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
                  Start a campaign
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
