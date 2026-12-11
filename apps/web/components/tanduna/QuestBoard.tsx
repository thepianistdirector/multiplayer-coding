import Link from 'next/link';
import { SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { humanize, plural } from './labels';
import { QUEST_SIZES, categoryLabel, openQuestCount, questFilterHref, type QuestBoard as Board, type QuestBoardEntry, type QuestBoardFilters } from '../../lib/quest-board';
import styles from './QuestBoard.module.css';

/**
 * The public quest board (rethink 2026-12-06): every open quest from every public
 * project, as a ticket that shows its contract at a glance: goal, acceptance
 * criteria, proof commands and the path fence. Everything shown is a saved task
 * field; nothing here is estimated.
 */
export function QuestBoard({ viewer, board, filters }: { viewer: Viewer; board: Board; filters: QuestBoardFilters }) {
  const filtered = Boolean(filters.q || filters.category || filters.unclaimed || filters.size);
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className="td-wrap">
            <h1 className={styles.title}>
              Pick a quest. <span>Ship it.</span>
            </h1>
            <p className={styles.lede}>Every quest comes from a project’s roadmap, with criteria and a fence. Your agent stays in its lane.</p>
            <form action="/quests" method="get" className={styles.search} role="search">
              <label htmlFor="quest-q" className="sr-only">
                Search quests
              </label>
              <input id="quest-q" name="q" type="search" defaultValue={filters.q} placeholder="Search quests or projects" className="td-input" />
              {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
              {filters.unclaimed ? <input type="hidden" name="open" value="1" /> : null}
              {filters.size ? <input type="hidden" name="size" value={filters.size} /> : null}
              <button type="submit" className="td-btn td-btn-hero">
                Search
              </button>
            </form>
            <nav aria-label="Quest filters" className={styles.chips}>
              <Link href={questFilterHref(filters, { unclaimed: !filters.unclaimed })} className={styles.chip} aria-current={filters.unclaimed ? 'true' : undefined} data-on={filters.unclaimed ? 'true' : undefined}>
                Ready to claim
              </Link>
              <span className={styles.sep} aria-hidden="true" />
              <Link href={questFilterHref(filters, { category: '' })} className={styles.chip} aria-current={!filters.category ? 'true' : undefined} data-on={!filters.category ? 'true' : undefined}>
                All
              </Link>
              {board.categories.map((category) => (
                <Link
                  key={category}
                  href={questFilterHref(filters, { category })}
                  className={styles.chip}
                  aria-current={filters.category === category ? 'true' : undefined}
                  data-on={filters.category === category ? 'true' : undefined}
                >
                  {categoryLabel(category)}
                </Link>
              ))}
            </nav>
            <nav aria-label="Quest size" className={styles.chips}>
              <span className={styles.chipLabel}>Size</span>
              <Link href={questFilterHref(filters, { size: '' })} className={styles.chip} aria-label="All sizes" aria-current={!filters.size ? 'true' : undefined} data-on={!filters.size ? 'true' : undefined}>
                All
              </Link>
              {QUEST_SIZES.map((size) => (
                <Link
                  key={size}
                  href={questFilterHref(filters, { size })}
                  className={styles.chip}
                  aria-label={`Size ${size}`}
                  aria-current={filters.size === size ? 'true' : undefined}
                  data-on={filters.size === size ? 'true' : undefined}
                >
                  {size}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <section className={styles.board} aria-labelledby="quest-count">
          <div className="td-wrap">
            <p id="quest-count" className={styles.count} aria-live="polite">
              {filtered ? `${board.matching.toLocaleString('en-US')} of ${openQuestCount(board.open)}` : openQuestCount(board.open)}
              {filtered ? (
                <Link href="/quests" className={styles.clear}>
                  Clear filters
                </Link>
              ) : null}
            </p>
            {board.quests.length > 0 ? (
              <ul className={styles.grid}>
                {board.quests.map((entry) => (
                  <QuestTicket key={entry.task.id} entry={entry} />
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
                  <p className={styles.emptyTitle}>{board.open > 0 ? 'No quest matches.' : 'No open quests yet.'}</p>
                  <p>{board.open > 0 ? 'Try another word or clear the filters.' : 'A quest shows up here when a maintainer publishes it.'}</p>
                  <div className={styles.emptyActions}>
                    {board.open > 0 ? (
                      <Link href="/quests" className="td-btn td-btn-lg">
                        Clear filters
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
                <p className={styles.emptyStub} aria-hidden="true">
                  <span>Quest</span>
                  <b>001</b>
                </p>
              </div>
            )}
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}

/** One quest as a ticket. The title is the keyboard route; the brief is a secondary link. */
export function QuestTicket({ entry }: { entry: QuestBoardEntry }) {
  const { project, task, sizeClass } = entry;
  const href = `/projects/${project.slug}/quests/${task.id}`;
  const wave = task.publication?.wave ?? null;
  const fence = task.allowedPaths.filter((path) => path !== '**');
  return (
    <li className={styles.ticket} data-claimed={task.claim ? 'true' : undefined}>
      <p className={styles.kicker}>
        <Link href={`/projects/${project.slug}`}>{project.name}</Link>
        {wave ? <span>{wave.name}</span> : null}
      </p>
      <h2 className={styles.name}>
        <Link href={href}>{task.title}</Link>
      </h2>
      {task.goal && task.goal !== task.title ? <p className={styles.goal}>{task.goal}</p> : null}
      <ul className={styles.contract} aria-label="Contract">
        {sizeClass ? <li>Size {sizeClass}</li> : null}
        <li>{plural(task.acceptanceCriteria.length, 'criterion', 'criteria')}</li>
        <li>{task.requiredCommands.length > 0 ? plural(task.requiredCommands.length, 'proof command') : 'Manual check'}</li>
        <li className={styles.fence} title={fence.join(', ') || 'Whole repository'}>
          {fence.length > 0 ? fence[0] + (fence.length > 1 ? ` +${fence.length - 1}` : '') : 'Whole repo'}
        </li>
      </ul>
      <div className={styles.stub}>
        {task.claim ? (
          <span className={styles.claimed}>Claimed · {task.claim.displayName}</span>
        ) : entry.available ? (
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
    </li>
  );
}
