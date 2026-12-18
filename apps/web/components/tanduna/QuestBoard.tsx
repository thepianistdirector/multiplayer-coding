'use client';

import Link from 'next/link';
import { SiteFrame, type Viewer } from './Frame';
import { DisclosureMenu } from './DisclosureMenu';
import { Icon } from './Icon';
import { humanize, plural } from './labels';
import { ModelInstructionHelp, ModelRequirementList } from './TaskModel';
import { QUEST_SIZES, categoryLabel, openQuestCount, questFilterHref, type QuestBoardDisplay as Board, type QuestBoardFilters } from '../../lib/quest-board';
import styles from './QuestBoard.module.css';

type QuestBoardEntry = Board['quests'][number];

/** Search, compare and inspect quests without losing the current results. */
export function QuestBoard({ viewer, board, filters }: { viewer: Viewer; board: Board; filters: QuestBoardFilters }) {
  const narrowed = Boolean(filters.q || filters.category || filters.size);
  const filtered = narrowed || filters.unclaimed;
  const onlyReady = filters.unclaimed && !narrowed;
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className={`td-wrap ${styles.tools}`}>
            <div>
              <h1 className={styles.title}>Quest board</h1>
              <p id="quest-search-hint" className={styles.lede}>Search by project, title, goal, allowed file or proof command.</p>
            </div>
            <form action="/quests" method="get" className={styles.search} role="search">
              <label htmlFor="quest-q" className="sr-only">
                Search quests
              </label>
              <div className="td-search">
                <Icon name="search" size={17} />
                <input key={filters.q} id="quest-q" name="q" type="search" aria-describedby="quest-search-hint" maxLength={120} defaultValue={filters.q} placeholder="Search quests" className="td-input" />
              </div>
              {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
              {filters.unclaimed ? <input type="hidden" name="open" value="1" /> : null}
              {filters.size ? <input type="hidden" name="size" value={filters.size} /> : null}
              <button type="submit" className="td-btn td-btn-hero">
                Search
              </button>
            </form>
            <nav aria-label="Quest filters" className={styles.chips}>
              <Link href={questFilterHref(filters, { unclaimed: true })} className={styles.chip} aria-current={filters.unclaimed ? 'true' : undefined}>
                <span className={styles.readyDot} aria-hidden="true" />Ready to claim
              </Link>
              <Link href={questFilterHref(filters, { unclaimed: false })} className={styles.chip} aria-current={!filters.unclaimed ? 'true' : undefined}>
                All open
              </Link>
            </nav>
            <DisclosureMenu
              label={<>Filters <Icon name="chevron-down" size={15} /></>}
              className={`td-menu ${styles.filters}`}
              summaryClassName={`td-btn ${styles.chip}`}
              panelClassName={styles.filterPanel ?? 'td-menu-panel'}
            >
              <nav aria-label="Quest size" className={styles.chips}>
                <span className={styles.chipLabel}>Size</span>
                <Link href={questFilterHref(filters, { size: '' })} className={styles.chip} aria-label="All sizes" aria-current={!filters.size ? 'true' : undefined}>
                  All
                </Link>
                {QUEST_SIZES.map((size) => (
                  <Link
                    key={size}
                    href={questFilterHref(filters, { size })}
                    className={styles.chip}
                    aria-label={`Size ${size}`}
                    aria-current={filters.size === size ? 'true' : undefined}
                  >
                    {size}
                  </Link>
                ))}
              </nav>
              {board.categories.length > 0 || filters.category ? (
                <nav aria-label="Quest category" className={`${styles.chips} ${styles.categories}`}>
                  <span className={styles.chipLabel}>Project category</span>
                  <Link href={questFilterHref(filters, { category: '' })} className={styles.chip} aria-current={!filters.category ? 'true' : undefined}>
                    All categories
                  </Link>
                  {board.categories.map((category) => (
                    <Link key={category} href={questFilterHref(filters, { category })} className={styles.chip} aria-current={filters.category === category ? 'true' : undefined}>
                      {categoryLabel(category)}
                    </Link>
                  ))}
                </nav>
              ) : null}
            </DisclosureMenu>
          </div>
        </header>

        <section className={styles.board} aria-labelledby="quest-count">
          <div className="td-wrap">
            {filters.size || filters.category ? (
              <nav aria-label="Applied filters" className={styles.applied}>
                {filters.size ? (
                  <Link href={questFilterHref(filters, { size: '' })} aria-label={`Remove size ${filters.size}`}>
                    Size {filters.size} <span aria-hidden="true">×</span>
                  </Link>
                ) : null}
                {filters.category ? (
                  <Link href={questFilterHref(filters, { category: '' })} aria-label={`Remove category ${categoryLabel(filters.category)}`}>
                    {categoryLabel(filters.category)} <span aria-hidden="true">×</span>
                  </Link>
                ) : null}
              </nav>
            ) : null}
            <p id="quest-count" className={styles.count} aria-live="polite">
              {filtered ? `${board.matching.toLocaleString('en-US')} of ${openQuestCount(board.open)}` : openQuestCount(board.open)}
              {narrowed && (board.quests.length > 0 || !board.open) ? (
                <Link href="/quests" className={styles.clear}>
                  Clear filters
                </Link>
              ) : null}
              {board.quests.length > 0 && !filters.size ? (
                <Link className={styles.shortcut} href={questFilterHref(filters, { unclaimed: true, size: 'S' })}>
                  Small, ready quests <Icon name="arrow-right" size={14} />
                </Link>
              ) : null}
            </p>
            {board.quests.length > 0 ? (
              <ul className={styles.grid} aria-label="Quests">
                {board.quests.map((entry) => (
                  <QuestTicket key={entry.task.id} entry={entry} query={filters.q} />
                ))}
              </ul>
            ) : null}
            {board.pages > 1 ? (
              <nav aria-label="Quest pages" className={styles.pages}>
                {board.page > 1 ? (
                  <Link href={questFilterHref(filters, { page: board.page - 1 })} className="td-btn td-btn-lg" rel="prev">
                    Previous
                  </Link>
                ) : null}
                <span>
                  Page {board.page} of {board.pages}
                </span>
                {board.page < board.pages ? (
                  <Link href={questFilterHref(filters, { page: board.page + 1 })} className="td-btn td-btn-lg" rel="next">
                    Next
                  </Link>
                ) : null}
              </nav>
            ) : null}
            {board.quests.length > 0 ? null : (
              <div className={styles.empty}>
                <div className={styles.emptyBody}>
                  <p className={styles.emptyTitle}>{!board.open ? 'No open quests yet.' : onlyReady ? 'No quests ready to claim.' : 'No quest matches.'}</p>
                  <p>{!board.open ? 'A quest shows up here when a maintainer publishes it.' : onlyReady ? 'See what’s in progress or waiting on other work.' : 'Try another word or clear the filters.'}</p>
                  <div className={styles.emptyActions}>
                    {board.open > 0 ? (
                      <Link href="/quests" className="td-btn td-btn-lg">
                        {onlyReady ? 'View all open quests' : 'Clear filters'}
                      </Link>
                    ) : null}
                    <Link href="/start" className={board.open > 0 ? 'td-btn td-btn-ghost td-btn-lg' : 'td-btn td-btn-hero'}>
                      Publish your roadmap
                      <Icon name="arrow-right" size={12} />
                    </Link>
                    {board.open > 0 ? null : (
                      <Link href="/projects" className="td-btn td-btn-lg">
                        Explore projects
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}

/** Keep matches in long goals or folded contract details visible before opening a ticket. */
function SearchContext({ entry, query }: { entry: QuestBoardEntry; query: string }) {
  const { project, task } = entry;
  const goal = task.goal && task.goal !== task.title ? <p className={styles.goal}>{task.goal}</p> : null;
  if (!query) return null;
  const match = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  if (match.test(project.name) || match.test(task.title)) return goal;
  for (const [label, items] of [['Goal', [task.goal]], ['Proof', task.requiredCommands], ['Allowed file', task.allowedPaths]] as const) {
    for (const text of items) {
      const hit = match.exec(text);
      if (!hit) continue;
      const before = Array.from(text.slice(0, hit.index));
      const after = Array.from(text.slice(hit.index + hit[0].length));
      const context = <>{before.length > 48 ? '…' : ''}{before.slice(-48).join('')}<mark>{hit[0]}</mark>{after.slice(0, 72).join('')}{after.length > 72 ? '…' : ''}</>;
      if (label === 'Goal') return <p className={styles.matchedGoal}>{context}</p>;
      return <>{goal}<p className={styles.match}><span>{label}</span><code>{context}</code></p></>;
    }
  }
  return goal;
}

/** One quest as a ticket. The title is the keyboard route; the brief is a secondary link. */
function QuestTicket({ entry, query = '' }: { entry: QuestBoardEntry; query?: string }) {
  const { project, task, sizeClass, prohibitedPaths } = entry;
  const href = `/projects/${project.slug}/quests/${task.id}`;
  const wave = task.wave;
  const fence = task.allowedPaths.includes('**') ? [] : task.allowedPaths;
  const exclusions = prohibitedPaths.length ? plural(prohibitedPaths.length, 'exclusion') : '';
  const scope = fence.length ? fence[0] + (fence.length > 1 ? ` +${fence.length - 1}` : '') : exclusions ? null : 'Whole repo';
  return (
    <li className={styles.ticket} data-claimed={task.claim ? 'true' : undefined}>
      <p className={styles.kicker}>
        <Link href={`/projects/${project.slug}`}>{project.name}</Link>
      </p>
      <div className={styles.work}>
        <h2 className={styles.name}>
          <Link href={href}>{task.title}</Link>
        </h2>
        <SearchContext entry={entry} query={query} />
      </div>
      <span className={styles.size}>Size {sizeClass}</span>
      <div className={styles.stub}>
        {task.claim ? (
          <span className={styles.claimed}>Claimed · {task.claim.displayName}</span>
        ) : task.available ? (
          <span className={styles.open}>Ready to claim</span>
        ) : (
          <span className={styles.waiting}>{task.status === 'READY' || task.status === 'BACKLOG' ? 'Waiting' : humanize(task.status)}</span>
        )}
        <a
          href={`/projects/${project.slug}/quests/${task.id}/brief`}
          className={styles.brief}
          aria-label={`Download the brief for ${task.title} (Markdown)`}
        >
          <Icon name="list" size={12} />
          Brief
        </a>
      </div>
      <details className={styles.preview} data-preview="">
        <summary>Preview <span className="sr-only">{task.title}</span><Icon name="chevron-down" size={14} /></summary>
        <div className={styles.previewBody}>
          <div>
            {wave ? <p className={styles.wave}>{wave}</p> : null}
            {task.goal && task.goal !== task.title && !query ? <p className={styles.goal}>{task.goal}</p> : null}
            <ul className={styles.contract} aria-label="Contract">
              <li>{plural(task.criteriaCount, 'criterion', 'criteria')}</li>
              <li>{task.requiredCommands.length > 0 ? plural(task.requiredCommands.length, 'proof command') : 'Manual check'}</li>
              {scope ? <li className={styles.fence} title={fence.join(', ') || undefined}>{scope}</li> : null}
              {exclusions ? <li>{exclusions}</li> : null}
            </ul>
            <h3>Done when</h3>
            {task.criteriaCount ? (
              <ul>{task.acceptanceCriteria.map((criterion, i) => <li key={i}>{criterion}</li>)}</ul>
            ) : <p>No acceptance criteria saved.</p>}
            {task.criteriaCount > 3 ? <p>{task.criteriaCount - 3} more on the quest page</p> : null}
          </div>
          <div>
            <h3>Allowed files</h3>
            <code>{fence.length ? fence.join(', ') : exclusions ? 'Any file except those listed below' : 'Whole repo'}</code>
            {exclusions ? (
              <>
                <h3>Excluded files</h3>
                <code>{prohibitedPaths.join(', ')}</code>
              </>
            ) : null}
            <h3>Proof</h3>
            {task.requiredCommands.length ? task.requiredCommands.map((command, i) => <code key={i}>{command}</code>) : <p>Manual check</p>}
            {task.allowedModels ? (
              <>
                <h3>Model instructions</h3>
                <ModelRequirementList requirement={{ allowed: task.allowedModels, note: null }} />
                <ModelInstructionHelp />
              </>
            ) : null}
          </div>
          <Link href={href} className="td-btn td-btn-sm">View full quest <Icon name="arrow-right" size={14} /></Link>
        </div>
      </details>
    </li>
  );
}
