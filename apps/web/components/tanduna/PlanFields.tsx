import Link from 'next/link';
import { useState } from 'react';
import { canMoveWave, canRemoveWave, waveLocked, type Plan, type Preview, type Quest, type Wave } from '../../lib/plan-editor';
import { Icon } from './Icon';
import styles from './PlanEditor.module.css';

export type Target = { kind: 'quest'; quest: Quest } | { kind: 'wave'; wave: Wave | null; key: string };
export type WaveValues = Pick<Wave, 'key' | 'name' | 'startsOn' | 'endsOn' | 'position'>;
export type QuestValues = { waveKey: string | null; links: string[] };

export function status(quest: Quest) {
  if (quest.status === 'CANCELLED') return 'Closed';
  if (!quest.current) return 'Replaced';
  if (quest.status === 'DONE') return 'Done';
  if (quest.available) return 'Ready to claim';
  if (quest.status === 'READY' || quest.status === 'BACKLOG') return 'Waiting';
  return quest.status.toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
}
export const label = (wave?: Wave) => wave ? `Wave ${wave.position} · ${wave.name}` : 'Outside waves';
export const dates = ({ startsOn, endsOn }: WaveValues) => startsOn && endsOn
  ? startsOn + ' – ' + endsOn : startsOn ? 'Starts ' + startsOn : endsOn ? 'Ends ' + endsOn : 'No dates set';

export function QuestFields({ slug, quest, plan, values, edit }: {
  slug: string; quest: Quest; plan: Plan; values: QuestValues; edit: (q: QuestValues) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(6);
  const { links, waveKey } = values;
  const selected = new Set(links);
  const byId = new Map(plan.quests.map(q => [q.questId, q]));
  const term = query.trim().toLowerCase();
  const results = plan.quests.filter(q => q.current && q.questId !== quest.questId && !selected.has(q.questId)
    && !['DONE', 'CANCELLED'].includes(q.status) && (q.title.toLowerCase().includes(term) || q.questId.toLowerCase().includes(term)));
  return (
    <>
      <div className={styles.summary}>
        <Link href={`/projects/${slug}/quests/${quest.questId}`} target="_blank" rel="noopener noreferrer">
          View quest <Icon name="external" size={13} />
        </Link>
        <span>{status(quest)} · Revision {quest.revision}</span>
        <code>{quest.questId}</code>
      </div>
      {quest.editable ? (
        <label className={styles.field}>Wave
          <select className="td-input" value={waveKey ?? ''} onChange={e => edit({ ...values, waveKey: e.target.value || null })}>
            <option value="">Outside waves</option>
            {plan.waves.map(w => <option key={w.key} value={w.key}>{label(w)}</option>)}
          </select>
        </label>
      ) : (
        <div className={styles.notice}>
          <strong>{label(plan.waves.find(w => w.key === waveKey))}</strong>
          <p>This quest is protected. Only unclaimed, unstarted open quests can move or change prerequisites.</p>
        </div>
      )}
      <section className={styles.field} aria-labelledby="current-links">
        <h3 id="current-links">Prerequisites ({links.length})</h3>
        {!links.length ? <p className={styles.hint}>This quest has no prerequisites.</p> : null}
        <ul className={styles.choices}>
          {links.map(id => {
            const q = byId.get(id);
            const title = q?.title ?? id;
            return (
              <li key={id}>
                <div><strong>{title}</strong>
                  <p className={!q || !q.current || q.status === 'CANCELLED' ? styles.warning : styles.hint}>
                    {!q ? 'Missing · still blocks this quest' : q.status === 'CANCELLED' ? 'Closed · counts as finished' : status(q)}
                  </p>
                </div>
                {quest.editable ? <button type="button" className="td-btn td-btn-sm" aria-label={'Remove ' + title}
                  onClick={() => edit({ ...values, links: links.filter(x => x !== id) })}>Remove</button> : null}
              </li>
            );
          })}
        </ul>
      </section>
      {quest.editable ? (
        <section className={styles.field}>
          <label htmlFor="plan-link">Add a prerequisite</label>
          <p className={styles.hint}>Choose work that must finish first. You can include a quest someone already holds.</p>
          <input className="td-input" id="plan-link" type="search" value={query} placeholder="Find an open quest by title or ID"
            onChange={e => { setQuery(e.target.value); setLimit(6); }} />
          <p className={styles.hint} role="status">{links.length >= 100 ? 'The limit is 100 prerequisites.' :
            results.length ? `${Math.min(limit, results.length)} of ${results.length} choices` : 'No other open quest matches.'}</p>
          <ul className={styles.choices}>
            {results.slice(0, limit).map(q => (
              <li key={q.questId}>
                <div><strong>{q.title}</strong>
                  <p className={styles.hint}>{status(q)} · {label(plan.waves.find(w => w.key === q.waveKey))}</p>
                </div>
                <button type="button" disabled={links.length >= 100} className="td-btn td-btn-sm" aria-label={'Add ' + q.title}
                  onClick={() => edit({ ...values, links: [...links, q.questId] })}>Add</button>
              </li>
            ))}
          </ul>
          {limit < results.length ? <button type="button" className="td-btn" onClick={() => setLimit(limit + 12)}>Show more choices</button> : null}
        </section>
      ) : null}
    </>
  );
}

export function WaveFields({ plan, wave, values, edit, remove, toggle }: {
  plan: Plan; wave: Wave | null; values: WaveValues; edit: (values: WaveValues) => void; remove: boolean; toggle: () => void;
}) {
  const locked = waveLocked(plan);
  const members = wave ? plan.quests.filter(q => q.waveKey === wave.key) : [];
  const fixed = wave && locked.has(wave.key);
  const removable = wave && canRemoveWave(plan, wave.key);
  return (
    <>
      {fixed ? <p className={styles.notice}>This wave contains protected quests. Its name, dates and position stay fixed.</p> : null}
      {remove ? <p className={styles.notice}>Removing this empty wave shifts later waves up one place. Check their new positions in the preview.</p> : (
        <fieldset className={styles.fields} disabled={Boolean(fixed)}>
          <label className={styles.field}>Wave name
            <input className="td-input" value={values.name} maxLength={80} placeholder="What will this wave deliver?"
              onChange={e => edit({ ...values, name: e.target.value })} required />
          </label>
          <div className={styles.pair}>
            <label className={styles.field}>Starts on
              <input className="td-input" type="date" value={values.startsOn ?? ''} max={values.endsOn ?? '9999-12-31'}
                onChange={e => edit({ ...values, startsOn: e.target.value || null })} />
            </label>
            <label className={styles.field}>Ends on
              <input className="td-input" type="date" value={values.endsOn ?? ''} min={values.startsOn ?? '0001-01-01'} max="9999-12-31"
                onChange={e => edit({ ...values, endsOn: e.target.value || null })} />
            </label>
          </div>
          <p className={styles.hint}>Both dates are optional.</p>
          {wave ? (
            <label className={styles.field}>Position
              <select className="td-input" value={values.position} onChange={e => edit({ ...values, position: Number(e.target.value) })}>
                {plan.waves.map(w => <option key={w.key} value={w.position}
                  disabled={!fixed && !canMoveWave(plan.waves, locked, wave.key, w.position)}>
                  {w.position}{w.key === wave.key ? ' · Current' : ' · ' + w.name}
                </option>)}
              </select>
            </label>
          ) : <p className={styles.hint}>This will be wave {plan.waves.length + 1}. Move quests into it after you save.</p>}
        </fieldset>
      )}
      {members.length ? <section className={styles.field}>
        <h3>Quests in this wave ({members.length})</h3>
        <ul className={styles.choices}>{members.map(q => <li key={q.questId}>
          <div><strong>{q.title}</strong><p className={styles.hint}>{status(q)}{q.editable ? '' : ' · Protected'}</p></div>
        </li>)}</ul>
        {!fixed ? <p className={styles.hint}>Move these quests before removing the wave.</p> : null}
      </section> : null}
      {removable ? <button className="td-btn" type="button" onClick={toggle}>{remove ? 'Keep wave' : 'Remove empty wave'}</button> : null}
      {wave && !removable && !members.length ? <p className={styles.hint}>Removing this wave would move protected work.</p> : null}
    </>
  );
}

export function ChangeList({ plan, preview }: { plan: Plan; preview: Preview }) {
  const waves = new Map(plan.waves.map(w => [w.key, w]));
  const quests = new Map(plan.quests.map(q => [q.questId, q]));
  const wave = (key: string | null) => key ? label(waves.get(key)) : 'Outside waves';
  const changedWaves = Object.entries(preview.changes.waves).sort((a, b) =>
    (a[1].after?.position ?? 0) - (b[1].after?.position ?? 0));
  return (
    <div className={styles.fields}>
      {Object.entries(preview.changes.quests).map(([id, { before, after }]) => {
        if (!before || !after) return null;
        const added = after.dependsOnQuestIds.filter(k => !before.dependsOnQuestIds.includes(k));
        const removed = before.dependsOnQuestIds.filter(k => !after.dependsOnQuestIds.includes(k));
        return (
          <section className={styles.diff} key={id}>
            <h3>{after.title}</h3>
            <p>{status(before)} {before.available !== after.available ? <>→ <strong>{status(after)}</strong></> : '(unchanged)'}</p>
            {before.waveKey !== after.waveKey ? <p>{wave(before.waveKey)} → <strong>{wave(after.waveKey)}</strong></p> : null}
            {added.map(k => <p key={k}><strong>Add prerequisite</strong> · {quests.get(k)?.title ?? k}</p>)}
            {removed.map(k => <p key={k}><strong>Remove prerequisite</strong> · {quests.get(k)?.title ?? k}</p>)}
            {!added.length && !removed.length && before.waveKey === after.waveKey ? <p>Reorder prerequisites</p> : null}
          </section>
        );
      })}
      {changedWaves.map(([key, { before, after }]) => (
        <section className={styles.diff} key={key}>
          <h3>{!after ? 'Remove empty wave' : before ? 'Change wave' : 'Add wave'}</h3>
          {before ? <p>Before · {label(before)} · {dates(before)}</p> : null}
          {after ? <p>After · <strong>{label(after)}</strong> · {dates(after)}</p> : null}
        </section>
      ))}
    </div>
  );
}
