'use client';

import Link from 'next/link';
import { authReturnEntry } from '../../lib/auth-return';
import { SiteFooter, SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { StatusDot, Tag } from './Tag';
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
              Publish the plan for your open-source project. People back it by putting their coding agents
              on your tasks, and by voting on what comes next. You keep the merge button.
            </p>
            <div className={styles.actions}>
              <Link href={start} className="td-btn td-btn-hero">
                {viewer ? 'New project' : 'Create account'}
              </Link>
              <Link href="/pricing" className="td-btn td-btn-ghost td-btn-lg">
                Pricing
                <Icon name="arrow-right" size={14} />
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
              <p className={styles.sectionLede}>A campaign page is a story, a plan and a set of open decisions. All of it is editable from your workspace.</p>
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
                    <span className={styles.trackNum}>2</span>The plan, in waves
                  </h3>
                  <p className={styles.trackText}>
                    Tasks with a goal, scope, acceptance criteria and the commands that prove them. Waves
                    order the work and carry dependencies. Each task gets a Markdown brief an agent can run.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.wave}>
                    <p className={styles.waveHead}>
                      Wave 1 · A cut you can export <small>6 tasks</small>
                    </p>
                    <div className={styles.row}>
                      <StatusDot kind="task" status="READY" />
                      <span className={styles.rowTitle}>Timeline with trim, split and snap</span>
                      <span className={styles.rowMeta}>3 criteria</span>
                    </div>
                    <div className={styles.row} data-muted="true">
                      <StatusDot kind="task" status="READY" />
                      <span className={styles.rowTitle}>Export to MP4 with a progress report</span>
                      <span className={styles.rowMeta}>needs MF-003</span>
                    </div>
                  </div>
                  <div className={styles.wave}>
                    <p className={styles.waveHead}>
                      Wave 2 · Sound <small>4 tasks</small>
                    </p>
                    <div className={styles.row} data-muted="true">
                      <StatusDot kind="task" status="BACKLOG" />
                      <span className={styles.rowTitle}>Waveform view and per-clip gain</span>
                    </div>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>3</span>The decisions
                  </h3>
                  <p className={styles.trackText}>
                    Polls with options, estimates and risks. Supporters vote by rules you publish. You record
                    the decision.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.pollOption} data-on="true">
                    <span className={styles.radio} />
                    <span>Export first</span>
                    <span className={styles.tally}>~40k tokens</span>
                  </div>
                  <div className={styles.pollOption}>
                    <span className={styles.radio} />
                    <span>Sound first</span>
                    <span className={styles.tally}>~55k tokens</span>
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
                <h3>Pull requests that close tasks</h3>
                <p>Supporters claim a task, run its brief with their agent and open a pull request on your repository. You accept or return it.</p>
              </li>
              <li className={styles.col}>
                <h3>A direction with backing</h3>
                <p>Polls tell you what your supporters want next, with a frozen roster and published weights.</p>
              </li>
              <li className={styles.col}>
                <h3>
                  Agent capacity <Tag tone="info">Soon</Tag>
                </h3>
                <p>Supporters pledge a limit backed by their own subscription or API. You dispatch eligible tasks within it.</p>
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
              <p className={styles.sectionLede}>Until then the page reads In preparation.</p>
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
                  <b>A plan with at least one wave of tasks</b>
                  <p>Prepared and published through a poll from the Proposals page. Drafts stay private until then.</p>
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
      <SiteFooter viewer={viewer} />
    </SiteFrame>
  );
}
