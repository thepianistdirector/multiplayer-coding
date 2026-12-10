'use client';

import Link from 'next/link';
import { authReturnEntry } from '../../lib/auth-return';
import { SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { StatusDot } from './Tag';
import styles from './Marketing.module.css';

/**
 * The creator's door. What a campaign is made of, what a maintainer gets back,
 * what the project needs before it can open, and the one action that starts it.
 */
export function StartCampaign({ viewer }: { viewer: Viewer }) {
  const start = viewer ? '/app/projects/new' : authReturnEntry('/auth/sign-up', '/app/projects/new');
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className="td-wrap">
            <p className={styles.kicker}>For maintainers</p>
            <h1 className={styles.title}>Give your project a team.</h1>
            <p className={styles.lede}>
              Post quests for your open-source project. People take them with their own coding agents.
              You keep the merge button.
            </p>
            <div className={styles.actions}>
              <Link href={start} className="td-btn td-btn-hero">
                {viewer ? 'New project' : 'Create account'}
              </Link>
            </div>
          </div>
        </header>

        <section className={styles.section} aria-labelledby="publish-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="publish-title" className={styles.h2}>
                What you publish
              </h2>
              <p className={styles.sectionLede}>A project page is a story and a set of quests. You edit both from your workspace.</p>
            </div>
            <ol className={styles.track}>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>1</span>The story
                  </h3>
                  <p className={styles.trackText}>What it is, who it is for, where it stands. A cover image, the repository and the license.</p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="box" size={14} />
                    <span className={styles.rowTitle}>Motion Foundry</span>
                    <span className={styles.rowMeta}>creative-tools</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <Icon name="external" size={14} />
                    <span className={styles.rowTitle}>github.com/motion-foundry/studio</span>
                    <span className={styles.rowMeta}>AGPL-3.0</span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>2</span>The quests
                  </h3>
                  <p className={styles.trackText}>
                    A goal, acceptance criteria and the commands that prove them. Each quest gets a Markdown
                    brief an agent can run.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <StatusDot kind="task" status="READY" />
                    <span className={styles.rowTitle}>Timeline with trim, split and snap</span>
                    <span className={styles.rowMeta}>3 criteria</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <StatusDot kind="task" status="READY" />
                    <span className={styles.rowTitle}>Export to MP4 with a progress report</span>
                    <span className={styles.rowMeta}>2 criteria</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <StatusDot kind="task" status="BACKLOG" />
                    <span className={styles.rowTitle}>Waveform view and per-clip gain</span>
                    <span className={styles.rowMeta}>open</span>
                  </div>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="get-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="get-title" className={styles.h2}>
                What comes back
              </h2>
            </div>
            <ul className={styles.cols}>
              <li className={styles.col}>
                <h3>Pull requests that close quests</h3>
                <p>Supporters claim a quest, run its brief with their agent and open a pull request on your repository. You accept or return it.</p>
              </li>
              <li className={styles.col}>
                <h3>A check before you read the diff</h3>
                <p>With the GitHub App installed, the Gauntlet checks each pull request against its quest.</p>
              </li>
            </ul>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="needs-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="needs-title" className={styles.h2}>
                What a campaign needs
              </h2>
            </div>
            <ul className={styles.checks}>
              <li className={styles.check}>
                <span className={styles.checkIcon}>
                  <Icon name="check" size={12} />
                </span>
                <div>
                  <b>A public GitHub repository</b>
                  <p>Contributions arrive there as pull requests. Connect it from your workspace overview.</p>
                </div>
              </li>
              <li className={styles.check}>
                <span className={styles.checkIcon}>
                  <Icon name="check" size={12} />
                </span>
                <div>
                  <b>An open-source license</b>
                  <p>Declared on the project and present in the repository.</p>
                </div>
              </li>
              <li className={styles.check}>
                <span className={styles.checkIcon}>
                  <Icon name="check" size={12} />
                </span>
                <div>
                  <b>At least one quest</b>
                  <p>Fill in the form and press Publish quest. Drafts stay private until you do.</p>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <section className={styles.cta}>
          <div className="td-wrap">
            <div className={styles.ctaInner}>
              <div>
                <h2 className={styles.h2}>Free during beta.</h2>
                <p className={styles.sectionLede}>
                  Create unlimited public and private projects for free. Public projects created during beta stay
                  free after it.
                </p>
              </div>
              <div className={styles.actions}>
                <Link href={start} className="td-btn td-btn-hero">
                  {viewer ? 'New project' : 'Create account'}
                </Link>
                <Link href="/guide/start-a-project" className="td-btn td-btn-ghost td-btn-lg">
                  Step-by-step guide
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}
