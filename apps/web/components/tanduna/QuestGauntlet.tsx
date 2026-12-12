import type { QuestGauntletView, GauntletPullView } from '@multiplayer/server';
import { GAUNTLET_REASON_MAX, GAUNTLET_SIZE_BUDGETS, GAUNTLET_SIZE_CLASSES, questBranch, raisedBudgetReason, type GauntletCheck } from '@multiplayer/domain';
import { waitedFor } from '../../lib/review-queue';
import { plural } from './labels';
import styles from './QuestGauntlet.module.css';

/**
 * The Gauntlet on a quest page: the rules a pull request must meet before a
 * maintainer reads it, and the verdict for each pull request that named this
 * quest. A verdict GitHub has not confirmed yet is labelled as such.
 */
export function QuestGauntlet({
  view,
  projectSlug,
  taskId,
  questUrl,
  allowedPaths,
  notice,
  saveAction,
  rerunAction,
}: {
  view: QuestGauntletView;
  projectSlug: string;
  taskId: string;
  questUrl: string;
  allowedPaths: readonly string[];
  notice: GauntletNotice | null;
  saveAction?: (formData: FormData) => Promise<void>;
  rerunAction?: (formData: FormData) => Promise<void>;
}) {
  // One rule covering the repository makes the others moot.
  const fence = allowedPaths.includes('**') ? [] : allowedPaths;
  return (
    <section aria-labelledby="gauntlet-title" className={styles.section}>
      <div className={styles.head}>
        <h2 id="gauntlet-title" tabIndex={-1}>The Gauntlet</h2>
        <span className={styles.count}>{plural(view.activity.total, 'linked pull request')}</span>
      </div>
      {view.activity.total > 0 ? <PullSummary view={view} /> : null}
      <p className={styles.lede}>Tanduna checks the pull request against this quest. GitHub runs the repository’s checks. A maintainer decides what to merge.</p>

      <details className={styles.fold}>
      <summary>The five checks</summary>
      <ol className={styles.rules} aria-label="Gauntlet rules">
        <li>
          <b>Link</b>
          <span>
            Branch <code>{questBranch(taskId)}</code>, or a line <code>Quest: {questUrl}</code> in the description.
          </span>
        </li>
        <li>
          <b>Claim</b>
          <span>
            Opened by the person who holds the claim, with their GitHub account{' '}
            <a href="/me/settings" className="td-link">linked on Tanduna</a>.
          </span>
        </li>
        <li>
          <b>Fence</b>
          <span>{fence.length > 0 ? <>Changes stay inside {fence.map((path, index) => <span key={path}>{index > 0 ? ', ' : ''}<code>{path}</code></span>)}.</> : 'Any path in the repository, except excluded paths.'}</span>
        </li>
        <li>
          <b>Size</b>
          <span>
            Up to <strong>{view.budget}</strong> changed lines
            {sizeOrigin(view)}. Lockfiles and generated files do not count. Going over does not bounce: the reviewer reads the pull request’s
            “Size justification” section.
          </span>
        </li>
        <li>
          <b>CI</b>
          <span>The repository’s own checks pass. A repository without CI is not penalised.</span>
        </li>
      </ol>
      </details>

      {notice ? (
        <p className={styles.notice} role={notice.tone === 'error' ? 'alert' : 'status'} data-tone={notice.tone}>
          {notice.message}
        </p>
      ) : null}

      {view.pulls.length > 0 ? (
        <ul className={styles.pulls} aria-label="Pull requests for this quest">
          {view.pulls.map((pull) => (
            <PullVerdict
              key={pull.number}
              pull={pull}
              rerun={view.canManage && rerunAction && pull.pullState === 'open' ? { action: rerunAction, projectSlug, taskId } : null}
            />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No pull request has named this quest yet.</p>
      )}

      {view.canManage && saveAction ? <GauntletRulesForm view={view} projectSlug={projectSlug} taskId={taskId} action={saveAction} /> : null}
    </section>
  );
}

function PullSummary({ view }: { view: QuestGauntletView }) {
  const a = view.activity;
  return (
    <div className={styles.activity}>
      <ul className={styles.breakdown} aria-label="Linked pull requests">
        <li>{a.open} open{a.drafts ? <span> · {plural(a.drafts, 'draft')}</span> : null}</li>
        <li>{a.merged} merged</li>
        <li>{a.closed} closed without merge</li>
      </ul>
      {a.openPassed > 0 ? <p>{plural(a.openPassed, 'open PR')} passed the Gauntlet.</p> : null}
      {a.reviewable ? (
        <p className={styles.waiting}>
          <b>{a.reviewable} awaiting review</b>
          {a.oldestPass !== null ? ` · ${a.reviewable > 1 ? 'oldest ' : ''}${waitedFor(a.oldestPass, Date.now())}` : null}
        </p>
      ) : null}
      <p>
        {a.authors ? plural(a.authors, 'GitHub author') : 'Authors unavailable'}
        {a.authors > 0 && a.unknownAuthors > 0 ? ` · Author unavailable for ${plural(a.unknownAuthors, 'PR')}` : null}
      </p>
      <p>{a.ciPassed ? `${plural(a.ciPassed, 'PR')} with a reported CI pass.` : 'No CI passes reported.'} Proof commands unverified.</p>
      <p>Model and token usage not reported.</p>
      {view.pulls.length < a.total ? (
        <p>Showing {view.pulls.length} of {a.total}. Open first, then most recently updated.</p>
      ) : null}
    </div>
  );
}

function ciLabel(pull: GauntletPullView) {
  switch (pull.checks.find((check) => check.key === 'ci')?.status) {
    case 'pass': return 'CI passed';
    case 'fail': return 'CI failed';
    case 'pending': return 'CI pending';
    default: return 'CI not reported';
  }
}

function sizeOrigin(view: QuestGauntletView): string {
  const reason = raisedBudgetReason(view.settings);
  if (reason) return ` (raised above size ${view.settings.sizeClass}: ${reason})`;
  return view.settings.maxChangedLines === null ? ` (size ${view.settings.sizeClass})` : ' (set by a maintainer)';
}

export type GauntletNotice = { tone: 'ok' | 'error'; message: string };

const NOTICES: Record<string, GauntletNotice> = {
  saved: { tone: 'ok', message: 'Gauntlet rules saved. They apply from the next push.' },
  reset: { tone: 'ok', message: 'Gauntlet rules reset to size M. They apply from the next push.' },
  invalid: {
    tone: 'error',
    message: 'Choose S, M or L, and a line budget between 1 and 20000, or leave the budget empty. A budget above the size class needs a one-line reason.',
  },
  forbidden: { tone: 'error', message: 'Only maintainers can change the Gauntlet rules.' },
  rerun: { tone: 'ok', message: 'Re-run requested. Each pull request below shows its latest verdict and whether GitHub has it yet.' },
  'rerun-wait': { tone: 'error', message: 'That pull request was checked under a minute ago. Re-run it again in a minute.' },
  'rerun-closed': { tone: 'error', message: 'Only an open pull request can be checked again.' },
  'rerun-forbidden': { tone: 'error', message: 'Only maintainers can re-run the Gauntlet.' },
  'rerun-unavailable': { tone: 'error', message: 'GitHub checks are not connected here, so nothing was re-run.' },
};

export function gauntletNotice(value: string | string[] | undefined): GauntletNotice | null {
  const key = Array.isArray(value) ? value[0] : value;
  return key ? (NOTICES[key] ?? null) : null;
}

const STAMP: Record<'PASSED' | 'BOUNCED' | 'PENDING', string> = { PASSED: 'Passed', BOUNCED: 'Bounced', PENDING: 'Waiting for CI' };
const CHECK_LABEL: Record<GauntletCheck['key'], string> = { link: 'Link', claim: 'Claim', fence: 'Fence', size: 'Size', ci: 'CI' };

type RerunControl = { action: (formData: FormData) => Promise<void>; projectSlug: string; taskId: string };

function PullVerdict({ pull, rerun }: { pull: GauntletPullView; rerun: RerunControl | null }) {
  const failing = pull.checks.filter((check) => check.status === 'fail' || check.status === 'pending' || check.status === 'warn');
  const state = pull.status ?? 'NONE';
  return (
    <li className={styles.pull} data-status={state}>
      <div className={styles.pullHead}>
        <span className={styles.stamp} data-status={state}>
          {pull.status ? STAMP[pull.status] : 'Not judged yet'}
        </span>
        {pull.htmlUrl.startsWith('https://') ? (
          <a href={pull.htmlUrl} className={styles.pullTitle} rel="noreferrer">
            #{pull.number} {pull.title || 'Pull request'}
          </a>
        ) : (
          <span className={styles.pullTitle}>#{pull.number} {pull.title || 'Pull request'}</span>
        )}
      </div>
      <p className={styles.meta}>
        <span>{pull.authorLogin?.trim() ? `@${pull.authorLogin}` : 'Author unavailable'}</span>
        {pull.changedLines !== null && pull.budget !== null ? <span>{pull.changedLines} / {pull.budget} lines at check</span> : null}
        <span>{pull.pullState === 'open' ? (pull.draft ? 'Draft' : 'Open') : pull.pullState === 'merged' ? 'Merged' : 'Closed without merge'}</span>
        <span>{ciLabel(pull)}</span>
        <span>{publishLabel(pull)}</span>
      </p>
      {failing.length > 0 ? (
        <ul className={styles.checks}>
          {failing.map((check) => (
            <li key={check.key} data-status={check.status}>
              <b>{CHECK_LABEL[check.key]}</b> {check.summary}
              {check.status === 'warn' && check.details.length > 0 ? (
                <span className={styles.justification}>
                  {check.details.map((line, index) => (
                    <span key={`${index}-${line}`}>{line}</span>
                  ))}
                </span>
              ) : check.details.length > 0 ? (
                <span className={styles.details}>
                  {check.details.map((detail) => (
                    <code key={detail}>{detail}</code>
                  ))}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {rerun ? (
        <form action={rerun.action} className={styles.rerun}>
          <input type="hidden" name="slug" value={rerun.projectSlug} />
          <input type="hidden" name="taskId" value={rerun.taskId} />
          <input type="hidden" name="pullNumber" value={pull.number} />
          <button type="submit" className="td-btn td-btn-sm" aria-label={`Re-run the Gauntlet on pull request #${pull.number}`}>
            Re-run the Gauntlet
          </button>
          <span>Judges the latest commit against the quest as saved now. Once a minute.</span>
        </form>
      ) : null}
    </li>
  );
}

/** Honest delivery state: only "On GitHub" once the provider confirmed the check run. */
function publishLabel(pull: GauntletPullView): string {
  if (pull.status === null) return 'Reading from GitHub';
  switch (pull.publishState) {
    case 'PUBLISHED':
      return 'On GitHub';
    case 'FAILED':
      return 'Not on GitHub yet: retrying';
    case 'PENDING':
      return 'Sending to GitHub';
    default:
      return 'Not sent to GitHub';
  }
}

function GauntletRulesForm({ view, projectSlug, taskId, action }: { view: QuestGauntletView; projectSlug: string; taskId: string; action: (formData: FormData) => Promise<void> }) {
  return (
    <form action={action} className={styles.form} aria-labelledby="gauntlet-rules-title">
      <h3 id="gauntlet-rules-title">Size rule</h3>
      <input type="hidden" name="slug" value={projectSlug} />
      <input type="hidden" name="taskId" value={taskId} />
      <fieldset className={styles.sizes}>
        <legend>Size class</legend>
        {GAUNTLET_SIZE_CLASSES.map((size) => (
          <label key={size}>
            <input type="radio" name="sizeClass" value={size} defaultChecked={view.settings.sizeClass === size} />
            <span>
              <b>{size}</b> {GAUNTLET_SIZE_BUDGETS[size]} lines
            </span>
          </label>
        ))}
      </fieldset>
      <label className={styles.override}>
        <span>Line budget override (optional)</span>
        <input type="number" name="maxChangedLines" min={1} max={20000} step={1} inputMode="numeric" defaultValue={view.settings.maxChangedLines ?? ''} className="td-input" />
      </label>
      <label className={styles.reason}>
        <span>Why this quest may be bigger (needed above the size class)</span>
        <input
          type="text"
          name="budgetReason"
          maxLength={GAUNTLET_REASON_MAX}
          placeholder="Large: migration plus UI"
          defaultValue={view.settings.budgetReason ?? ''}
          className="td-input"
        />
      </label>
      <div className={styles.formActions}>
        <button type="submit" name="intent" value="save" className="td-btn">
          Save rule
        </button>
        {view.isDefault ? null : (
          <button type="submit" name="intent" value="reset" className="td-btn td-btn-ghost">
            Reset to M
          </button>
        )}
      </div>
    </form>
  );
}
