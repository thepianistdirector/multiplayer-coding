'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { linkWarnings, waveLocked, type Plan, type Quest } from '../../lib/plan-editor';
import { ContentTitle } from './LocationBar';
import { Icon } from './Icon';
import { PlanChange, type PlanActions } from './PlanChange';
import { dates, label, status, type Target } from './PlanFields';
import styles from './PlanEditor.module.css';

const filters = {
  active: 'Open quests', available: 'Ready to claim', waiting: 'Waiting', links: 'Check links', locked: 'Protected', history: 'History',
};

const open = (q: Quest) => q.current && q.status !== 'DONE' && q.status !== 'CANCELLED';

type Props = PlanActions & { slug: string; name: string; initial: Plan };

export function PlanEditor({ slug, name, initial, ...actions }: Props) {
  const [plan, setPlan] = useState(initial);
  const [target, setTarget] = useState<Target | null>(null);
  const [tab, setTab] = useState<'quests' | 'waves'>('quests');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<keyof typeof filters>('active');
  const [message, setMessage] = useState('');
  const notice = useRef<HTMLParagraphElement>(null);
  const index = useMemo(() => {
    const quests = new Map(plan.quests.map(q => [q.questId, q]));
    const waves = new Map(plan.waves.map(w => [w.key, w]));
    const warnings = new Map(plan.quests.map(q => [q.questId, linkWarnings(q, quests).length]));
    const counts = new Map<string, number>();
    for (const { waveKey } of plan.quests) if (waveKey) counts.set(waveKey, (counts.get(waveKey) ?? 0) + 1);
    const position = (q: Quest) => waves.get(q.waveKey ?? '')?.position ?? Infinity;
    const ordered = [...plan.quests].sort((a, b) => position(a) - position(b)
      || (a.roadmapPosition ?? Infinity) - (b.roadmapPosition ?? Infinity)
      || a.questId.localeCompare(b.questId, 'en'));
    const active = ordered.filter(open);
    return {
      quests, waves, counts, warnings, locked: waveLocked(plan),
      lists: {
        active, available: active.filter(q => q.available),
        waiting: active.filter(q => !q.available && ['READY', 'BACKLOG'].includes(q.status)),
        links: active.filter(q => warnings.get(q.questId)), locked: active.filter(q => !q.editable),
        history: ordered.filter(q => !open(q)),
      },
    };
  }, [plan]);
  const term = query.trim().toLowerCase();
  const visible = index.lists[filter].filter(q => [q.title, q.questId, index.waves.get(q.waveKey ?? '')?.name]
    .some(value => value?.toLowerCase().includes(term)));
  function show(next: Target) {
    setMessage('');
    setTarget(next);
  }
  function updated(next: Plan, text: string) {
    setPlan(next);
    setTarget(null);
    setMessage(text);
    requestAnimationFrame(() => notice.current?.focus());
  }
  const flagged = index.lists.links.length;
  return (
    <div className={styles.editor}>
      <ContentTitle title="Waves and prerequisites" sub={name}
        actions={<Link className="td-btn" href={`/projects/${slug}`}>View roadmap <Icon name="arrow-right" size={14} /></Link>} />
      {message ? <p role="status" ref={notice} tabIndex={-1} className={styles.success}>{message}</p> : null}
      {!plan.writesEnabled ? <p className={styles.notice}>Saving is paused. You can still preview a change.</p> : null}
      <div className={styles.overview}>
        <div>
          <p className={styles.kicker}>Published work</p>
          <h2>{index.lists.available.length} ready to claim <span>of {index.lists.active.length} open</span></h2>
          <p>Group work into waves. Add a prerequisite when one quest must wait for another.</p>
        </div>
        {flagged ? (
          <button type="button" className={styles.inspect} onClick={() => { setTab('quests'); setQuery(''); setFilter('links'); }}>
            <Icon name="info" size={18} />
            <span><strong>{flagged} {flagged === 1 ? 'quest has' : 'quests have'} links to check</strong>
              <span>Review closed or missing prerequisites</span></span>
            <Icon name="arrow-right" size={16} />
          </button>
        ) : null}
      </div>
      <div className={styles.tabs}>
        <div role="group" aria-label="Plan view">
          <button type="button" aria-pressed={tab === 'quests'} onClick={() => setTab('quests')}>Quests <span>{plan.quests.length}</span></button>
          <button type="button" aria-pressed={tab === 'waves'} onClick={() => setTab('waves')}>Waves <span>{plan.waves.length}</span></button>
        </div>
        <button type="button" className="td-btn td-btn-primary" onClick={() => show({ kind: 'wave', wave: null, key: 'new:' + crypto.randomUUID() })}>
          <Icon name="plus" size={14} /> Add wave
        </button>
      </div>
      {tab === 'quests' ? (
        <>
          <div className={styles.find}>
            <label className="td-search">
              <span className="sr-only">Find a quest</span>
              <Icon name="search" />
              <input className="td-input" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find by title, wave or ID" />
            </label>
            <select aria-label="Filter quests" className="td-input" value={filter} onChange={e => setFilter(e.target.value as keyof typeof filters)}>
              {Object.entries(filters).map(([key, text]) => <option key={key} value={key}>{text} ({index.lists[key as keyof typeof filters].length})</option>)}
            </select>
          </div>
          <p className={styles.help} role="status">{visible.length} {visible.length === 1 ? 'quest' : 'quests'} shown. Protected work stays in place.</p>
          {filter === 'links' ? (
            <p className={styles.notice}>A closed quest counts as finished. A missing prerequisite still blocks the quest. Check each link against the brief before changing it.</p>
          ) : null}
          <ul className={styles.list} aria-label="Published quests">
            {visible.map(q => {
              const issues = index.warnings.get(q.questId);
              return (
                <li key={q.questId}>
                  <div className={styles.description}>
                    <span className={styles.subtitle}>{label(index.waves.get(q.waveKey ?? ''))}</span>
                    <h3>{q.title}</h3>
                    <p>{q.dependsOnQuestIds.length} {q.dependsOnQuestIds.length === 1 ? 'prerequisite' : 'prerequisites'}
                      {issues ? <span className={styles.warning}> · {issues} to check</span> : null}
                    </p>
                  </div>
                  <span className={styles.state} data-ready={open(q) && q.available}>{status(q)}</span>
                  <button className="td-btn td-btn-sm" type="button" aria-label={(q.editable ? 'Edit ' : 'Inspect ') + q.title}
                    onClick={() => show({ kind: 'quest', quest: q })}>
                    {q.editable ? 'Edit' : 'Inspect'} <Icon name="chevron-right" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
          {visible.length === 0 ? <div className={styles.empty}>
            {plan.quests.length ? <>No match in this view. <button type="button" onClick={() => { setFilter('active'); setQuery(''); }}>Show open quests</button></>
              : 'Publish a quest to place it in a wave or add a prerequisite.'}
          </div> : null}
        </>
      ) : (
        <>
          <p className={styles.help}>Waves with protected work keep their name, dates and position. Only empty waves can be removed.</p>
          <ol className={styles.list} aria-label="Waves in roadmap order">
            {plan.waves.map(w => {
              const locked = index.locked.has(w.key);
              const count = index.counts.get(w.key) ?? 0;
              return (
                <li key={w.key}>
                  <div className={styles.description}>
                    <span className={styles.subtitle}>Wave {w.position} · {count} {count === 1 ? 'quest' : 'quests'}</span>
                    <h3>{w.name}</h3>
                    <p>{dates(w)}</p>
                  </div>
                  <span className={styles.state}>{locked ? 'Protected' : count ? 'Editable' : 'Empty'}</span>
                  <button className="td-btn td-btn-sm" type="button" aria-label={(locked ? 'Inspect ' : 'Edit ') + w.name}
                    onClick={() => show({ kind: 'wave', wave: w, key: w.key })}>
                    {locked ? 'Inspect' : 'Edit'} <Icon name="chevron-right" size={14} />
                  </button>
                </li>
              );
            })}
          </ol>
          {!plan.waves.length ? <p className={styles.empty}>Add your first wave, then choose which quests belong to it.</p> : null}
        </>
      )}
      {target ? <PlanChange {...actions} target={target} plan={plan} slug={slug} close={() => setTarget(null)} updated={updated} /> : null}
    </div>
  );
}
