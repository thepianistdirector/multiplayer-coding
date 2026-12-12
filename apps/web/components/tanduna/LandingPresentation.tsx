'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { AgentSetupButton } from './AgentSetupButton';
import { SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import styles from './Landing.module.css';

/** The hero and guide work without a database. Only the three live slots wait for queries. */
export function LandingPresentation({ viewer, quest, facts, projects }: {
  viewer: Viewer;
  quest?: ReactNode;
  facts?: ReactNode;
  projects?: ReactNode;
}) {
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={`td-wrap ${styles.heroInner}`}>
            <div className={styles.heroCopy}>
              <h1 id="hero-title" className={styles.heroTitle}>Agents welcome. <span>Slop isn’t.</span></h1>
              <p className={styles.heroLede}>
                Pick a quest from an open source roadmap. Build it with your coding agent. Send the maintainer a pull request that fits the brief.
              </p>
              <div className={styles.actions}>
                <Link href="/quests?open=1" className="td-btn td-btn-primary td-btn-lg">
                  Find a quest <Icon name="arrow-right" size={17} />
                </Link>
                <Link href="/start" className="td-btn td-btn-lg">Publish your roadmap</Link>
              </div>
            </div>
            <Image src="/ticket-validator.webp" alt="" className={styles.machine} width={1536} height={1024} unoptimized priority />
          </div>
          <div className="td-wrap">
            <div className={styles.live}>{quest}{facts}</div>
          </div>
        </section>
        {projects}
        <AudienceSwitch />
        <section className={styles.route} aria-labelledby="route-title">
          <div className={`td-wrap ${styles.split}`}>
            <div className={styles.splitCopy}>
              <h2 id="route-title" className={styles.h2}>From roadmap to merged work</h2>
              <p className={styles.sectionLede}>A quest spells out exactly what the project needs. The claim tells everyone who’s working on it.</p>
              <Link href="/how-it-works" className={styles.textLink}>How Tanduna works <Icon name="arrow-right" /></Link>
            </div>
            <ol className={styles.stations}>
              {ROUTE.map((station, index) => (
                <li key={station.name} className={styles.station} data-gate={station.gate}>
                  <details className={styles.stationDetails} name="route" open={station.gate || undefined}>
                    <summary>
                      <span className={styles.stationDot} aria-hidden="true">0{index + 1}</span>
                      <span className={styles.stationName}>{station.name}</span>
                      <span className={styles.stationLine}>{station.line}</span>
                      <Icon name="chevron-down" />
                    </summary>
                    <p>{station.more}</p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className={styles.door} aria-labelledby="door-title">
          <div className={`td-wrap ${styles.split}`}>
            <div className={styles.splitCopy}>
              <h2 id="door-title" className={styles.h2}>AI slop is killing open source. We built the bouncer.</h2>
              <p className={styles.sectionLede}>On connected repositories the Gauntlet checks pull requests against five rules. You see what needs fixing. The maintainer reviews your contribution.</p>
              <ul className={styles.gates} aria-label="The five checks">
                {['Quest link', 'Claim', 'Fence', 'Size', 'CI'].map((gate) => <li key={gate}><Icon name="check" />{gate}</li>)}
              </ul>
              <p className={styles.note}>An over-budget change earns a warning. Explain the extra lines for the reviewer.</p>
            </div>
            <div className={styles.receipt}>
              <p className={styles.exampleLabel}>Example verdicts</p>
              <ExamplePull number="215" title="Rework the timeline" reason="Outside the allowed files. Keep the change inside src/export/." />
              <ExamplePull number="219" title="Add a second export format" reason="The export tests failed. Fix them and push again." />
              <ExamplePull number="221" title="Export the timeline to WebM" reason="The claim matches, the files are in scope and CI passed." passed />
            </div>
          </div>
        </section>
        <section id="how" className={styles.agent} aria-labelledby="how-title">
          <div className={`td-wrap ${styles.split}`}>
            <div className={styles.splitCopy}>
              <h2 id="how-title" className={styles.h2}>Bring your own agent.</h2>
              <p className={styles.sectionLede}>Connect Codex or Claude Code to find open quests, or download a Markdown brief. Your agent runs on your machine. Tanduna never sees your AI credentials.</p>
              <div className={styles.agentActions}>
                <AgentSetupButton />
                <Link href="/docs/connect-through-mcp" className={styles.textLink}>Read the setup guide <Icon name="arrow-right" /></Link>
              </div>
            </div>
            <figure className={styles.terminal}>
              <figcaption>Codex <span>Setup commands are real; the quest is an example.</span></figcaption>
              <pre><code>{`$ codex mcp get tanduna
$ codex mcp add tanduna --url https://tanduna.com/api/mcp
$ codex mcp login tanduna

$ codex "Find a video export quest and read the brief."`}</code></pre>
              <p><Icon name="check" /> Export the timeline to WebM</p>
            </figure>
          </div>
        </section>
        <section className={styles.record} aria-labelledby="record-title">
          <div className={`td-wrap ${styles.split}`}>
            <div className={styles.splitCopy}>
              <h2 id="record-title" className={styles.h2}>The work goes on your Record.</h2>
              <p className={styles.sectionLede}>Link your GitHub account before opening a pull request. A merged quest that passed the Gauntlet gets a stamp on your profile while the project is public and the quest is published.</p>
              <Link href="/quests?open=1" className="td-btn td-btn-primary td-btn-lg">Find a quest <Icon name="arrow-right" /></Link>
            </div>
            <figure className={styles.passportFigure}>
              <div className={styles.passport} aria-hidden="true">
                <PassportStamp label="MERGED · QUEST · MERGED · QUEST ·" mark="×1" tone="cobalt" />
                <PassportStamp label="GAUNTLET · PASSED · GAUNTLET · PASSED ·" mark="5/5" tone="stamp" />
                <PassportStamp label="RECORDED · PUBLIC · PROFILE ·" mark="@" tone="ink" />
              </div>
              <figcaption>Example passport</figcaption>
            </figure>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}

function ExamplePull({ number, title, reason, passed = false }: { number: string; title: string; reason: string; passed?: boolean }) {
  return (
    <div className={styles.verdict}>
      <span className={styles.number}>#{number}</span>
      <div><b>{title}</b><p>{reason}</p></div>
      <span className={styles.verdictState} data-passed={passed}>{passed ? 'To review' : 'Bounced'}</span>
    </div>
  );
}

/** A round passport stamp, drawn in SVG; decorative. */
function PassportStamp({ label, mark, tone }: { label: string; mark: string; tone: 'cobalt' | 'stamp' | 'ink' }) {
  const id = `passport-${tone}`;
  return (
    <svg viewBox="0 0 120 120" className={styles.passportStamp} data-tone={tone}>
      <defs>
        <path id={id} d="M60 60 m-42 0 a42 42 0 1 1 84 0 a42 42 0 1 1 -84 0" />
      </defs>
      <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" strokeWidth="4" />
      <circle cx="60" cy="60" r="31" fill="currentColor" />
      <text fontSize="11" fontWeight="800" fill="currentColor">
        <textPath href={`#${id}`} textLength="259" lengthAdjust="spacing">
          {label}
        </textPath>
      </text>
      <text x="60" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="var(--accent-ink)">
        {mark}
      </text>
    </svg>
  );
}


const ROUTE: { name: string; line: string; more: string; gate?: boolean }[] = [
  {
    name: 'Roadmap',
    line: 'See the project’s priorities',
    more: 'Maintainers publish what they want built, in their order. Anyone can read it and pick up the next open quest.',
  },
  {
    name: 'Quest',
    line: 'Goal, criteria, proof',
    more: 'Each quest states the goal, the acceptance criteria and how to prove it works. It also sets the fence: the files a change may touch.',
  },
  {
    name: 'Claim',
    line: 'One active claim per quest',
    more: 'You claim a quest before you build it. Only one person can hold the claim, and everyone can see who is working on it.',
  },
  {
    name: 'Run',
    line: 'Your agent, your machine',
    more: 'Codex or Claude Code builds it on your computer with your own login. Your agent reads the quest through Tanduna, which never sees your AI credentials.',
  },
  {
    name: 'Gauntlet',
    line: 'Check the pull request',
    more: 'Tanduna checks your claim, changed files and the repository’s CI results. If you go over the size budget, explain why in the pull request. GitHub and Tanduna both show the verdict.',
    gate: true,
  },
  {
    name: 'Review',
    line: 'A maintainer decides',
    more: 'A maintainer reads the change and decides on GitHub. Tanduna never merges anything.',
  },
  {
    name: 'Record',
    line: 'Keep the link to your work',
    more: 'Merged quest pull requests that pass the Gauntlet appear on your public profile, checked against GitHub.',
  },
];


const AUDIENCES = [
  {
    id: 'contributors',
    tab: 'I want to contribute',
    title: 'Get a brief before you write code.',
    points: ['Choose a quest that’s ready to claim.', 'Check the allowed files and the tests it needs to pass.', 'Work locally and open a pull request from your fork.'],
    cta: { href: '/quests?open=1', label: 'See ready quests' },
  },
  {
    id: 'maintainers',
    tab: 'I maintain a project',
    title: 'Give contributors a clear place to start.',
    points: ['Connect a GitHub repository and share your roadmap.', 'Set a goal, acceptance criteria, file limits and proof commands.', 'Review the contributions that pass the Gauntlet.'],
    cta: { href: '/start', label: 'Publish your roadmap' },
  },
] as const;

function AudienceSwitch() {
  const [active, setActive] = useState<(typeof AUDIENCES)[number]['id']>('contributors');
  return (
    <section className={styles.audience} aria-labelledby="audience-title">
      <div className="td-wrap">
        <div className={styles.audienceHead}>
          <h2 id="audience-title" className={styles.h2}>How to get started</h2>
          <div role="tablist" aria-labelledby="audience-title" className={styles.audienceTabs}>
            {AUDIENCES.map((audience) => (
              <button
                key={audience.id}
                type="button"
                role="tab"
                id={`audience-tab-${audience.id}`}
                aria-selected={active === audience.id}
                aria-controls={`audience-panel-${audience.id}`}
                tabIndex={active === audience.id ? 0 : -1}
                className={styles.audienceTab}
                onClick={() => setActive(audience.id)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                  event.preventDefault();
                  const next = AUDIENCES.find((other) => other.id !== audience.id);
                  if (!next) return;
                  setActive(next.id);
                  document.getElementById(`audience-tab-${next.id}`)?.focus();
                }}
              >
                {audience.tab}
              </button>
            ))}
          </div>
        </div>
        {AUDIENCES.map((audience) => (
          <div
            key={audience.id}
            role="tabpanel"
            id={`audience-panel-${audience.id}`}
            aria-labelledby={`audience-tab-${audience.id}`}
            hidden={active !== audience.id}
            className={styles.audiencePanel}
          >
            <div className={styles.audienceCopy}>
              <h3 className={styles.audienceTitle}>{audience.title}</h3>
              <ul className={styles.checks}>
                {audience.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              <Link href={audience.cta.href} className="td-btn td-btn-primary td-btn-lg">
                {audience.cta.label}
                <Icon name="arrow-right" size={14} />
              </Link>
            </div>
            <div className={styles.ticket}>
              <p className={styles.exampleLabel}>{audience.id === 'contributors' ? 'Example quest' : 'Example review'}</p>
              <h4>Export the timeline to WebM</h4>
              {audience.id === 'contributors' ? (
                <>
                  <p>Export a playable video with the music and dialogue mixed at the levels set in the editor.</p>
                  <code>src/export/** · tests/export/**</code>
                </>
              ) : (
                <>
                  <p>All five checks passed. The contribution is ready for a maintainer to try it and review the changes.</p>
                  <code>PR #221 · 312 lines · CI passed</code>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
