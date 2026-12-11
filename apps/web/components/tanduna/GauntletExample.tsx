'use client';

import { defaultGauntletSettings, evaluateGauntlet, gauntletBudget, type GauntletCheck } from '@multiplayer/domain';
import { useState } from 'react';
import styles from './Marketing.module.css';

const EXAMPLES = ['In scope', 'Extra file', 'Over budget', 'CI running'] as const;
const CHECKS = { link: 'Quest link', claim: 'Claim', fence: 'Allowed files', size: 'Size', ci: 'CI' };
const STATUS = { pass: 'Pass', fail: 'Fail', warn: 'Warning', pending: 'Pending', skip: 'Skipped' };
const LABELS = { PASSED: 'Ready for review', BOUNCED: 'Bounced', PENDING: 'Waiting for CI' };
const SETTINGS = defaultGauntletSettings();

/** Only the input is illustrative. The shared evaluator is the one that handles a real pull. */
export function GauntletExample() {
  const [example, choose] = useState<(typeof EXAMPLES)[number]>('Extra file');
  const changes = [{ path: 'src/export/webm.ts', additions: example === 'Over budget' ? gauntletBudget(SETTINGS) + 80 : 144, deletions: 12 }];
  if (example === 'Extra file') changes.push({ path: 'src/player/theme.css', additions: 6, deletions: 1 });
  const verdict = evaluateGauntlet({
    link: { kind: 'linked', taskId: 'tsk_example', via: 'branch' },
    quest: {
      id: 'tsk_example', open: true, published: true, settings: SETTINGS,
      allowedPaths: ['src/export/**', 'tests/export/**'], prohibitedPaths: [],
    },
    sameRepository: true,
    claim: { holderProviderUserId: 'example', holderName: 'Example contributor' },
    authorProviderUserId: 'example',
    files: changes,
    ciChecks: [{ name: 'Export tests', state: example === 'CI running' ? 'pending' : 'success' }],
  });
  const issue = verdict.checks.find((check) => check.status !== 'pass');
  return (
    <section className={styles.paper} aria-label="Example pull request">
      <div className={styles.paperHead}>
        <span>Example pull request</span>
        <span>{verdict.changedLines} of {verdict.budget} lines</span>
      </div>
      <h2>Export the timeline to WebM</h2>
      <p className={styles.constraint}>Allowed files <code>src/export/**</code> and <code>tests/export/**</code></p>
      <div className={styles.choices} role="group" aria-label="Example changes">
        {EXAMPLES.map((name) => (
          <button key={name} type="button" aria-pressed={name === example} onClick={() => choose(name)}>
            {name}
          </button>
        ))}
      </div>
      <ul className={styles.checks} aria-label="Gauntlet checks">
        {verdict.checks.map((check) => (
          <li key={check.key}>
            {CHECKS[check.key]}
            <span data-state={check.status}>{STATUS[check.status]}</span>
          </li>
        ))}
      </ul>
      <div role="status" aria-atomic="true" className={styles.outcome} data-state={issue?.status ?? 'pass'}>
        <strong>{LABELS[verdict.status]}</strong>
        <p>{explain(issue)}</p>
      </div>
    </section>
  );
}

function explain(issue: GauntletCheck | undefined) {
  if (!issue) return 'The checks passed. A maintainer still needs to review the change on GitHub.';
  if (issue.reason === 'outside_fence') return <>Move <code>{issue.details[0]}</code> to a separate change and push again.</>;
  if (issue.status === 'warn') return <>Add a <code>## Size justification</code> to explain the extra lines to the reviewer.</>;
  return issue.summary;
}
