'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  PROJECT_ROADMAP_LIMITS as limits,
  PROJECT_ROADMAP_QUARTER_STATUSES,
  parseProjectRoadmap,
  type ProjectRoadmap,
  type ProjectRoadmapQuarterStatus,
  type ProjectRoadmapView,
} from '@multiplayer/server/project-roadmap';
import { IMPORT_LIMIT, importRoadmap, roadmapFile, type RoadmapSaveResult } from '../../lib/roadmap-editor';
import { ContentTitle } from './LocationBar';
import { HumanRoadmap } from './HumanRoadmap';
import { Icon } from './Icon';
import { usePrehydrationDraft } from './usePrehydrationDraft';
import styles from './RoadmapEditor.module.css';

type Group = 'horizons' | 'quarters';
type Selection = { group: Group; index: number } | null;
type Props = {
  name: string;
  slug: string;
  initial: ProjectRoadmapView;
  save: (version: number | null, draft: ProjectRoadmap) => Promise<RoadmapSaveResult>;
};
const empty: ProjectRoadmap = { vision: '', horizons: [], quarters: [] };
const groups = ['horizons', 'quarters'] as const;
const singular = { horizons: 'Horizon', quarters: 'Quarter' };
const failures = {
  conflict: 'Someone changed this roadmap. Your draft is still here.',
  unavailable: 'You need project editing access to save this roadmap.',
  invalid: 'Check the draft for missing or invalid fields.',
  unknown: 'We could not confirm this save. Your draft is still here.',
};

function download(roadmap: ProjectRoadmap) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([roadmapFile(roadmap)], { type: 'application/json' }));
  anchor.download = 'roadmap.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

/** One editable section at a time. The preview and the saved page use the same reader. */
export function RoadmapEditor({ name, slug, initial, save }: Props) {
  const [base, setBase] = useState(initial);
  const [draft, setDraft] = useState(initial.roadmap ?? empty);
  const [selected, setSelected] = useState<Selection>(null);
  const [review, setReview] = useState<ProjectRoadmap | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RoadmapSaveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [requested, setRequested] = useState<{ id: string } | null>(null);
  const focus = (id: string) => setRequested({ id });
  // Focus the newly rendered field before the next input rather than stealing a later keystroke.
  useLayoutEffect(() => {
    if (requested) document.getElementById(requested.id)?.focus();
  }, [requested]);

  const formId = usePrehydrationDraft(({ data }) => {
    const text = data.get('vision');
    if (typeof text === 'string') setDraft((d) => ({ ...d, vision: text }));
  });
  const shown = review ?? draft;
  const imported = review !== null && review !== draft;
  const dirty = roadmapFile(shown) !== roadmapFile(base.roadmap ?? empty);
  const blocked = result && result.status !== 'saved' && result.status !== 'invalid';

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function select(section: Selection) {
    setSelected(section);
    focus(section ? 'milestone-label' : 'project-vision');
  }

  function change(next: ProjectRoadmap) {
    setDraft(next);
    setError('');
    if (!blocked) setResult(null);
  }

  const entry = selected ? draft[selected.group][selected.index] : null;
  const quarter = selected?.group === 'quarters' ? draft.quarters[selected.index] : null;
  function update(patch: Partial<ProjectRoadmap['quarters'][number]>) {
    if (!selected) return;
    const { group, index } = selected;
    change({ ...draft, [group]: draft[group].map((value, i) => i === index ? { ...value, ...patch } : value) });
  }

  function add(group: Group) {
    const entries = draft[group];
    if (entries.length >= limits[group]) return;
    const row = { label: '', summary: '', goals: [] };
    const item = group === 'quarters' ? { ...row, theme: '', status: entries.length ? 'later' : 'now' } : row;
    change({ ...draft, [group]: [...entries, item] });
    select({ group, index: entries.length });
  }

  function move(direction: -1 | 0 | 1) {
    if (!selected || !entry) return;
    const { group, index } = selected;
    const entries = [...draft[group]];
    entries.splice(index, 1);
    if (direction) entries.splice(index + direction, 0, entry);
    change({ ...draft, [group]: entries });
    const next = Math.min(entries.length - 1, index + direction);
    select(next < 0 ? null : { group, index: next });
  }

  function preview() {
    try {
      parseProjectRoadmap(draft);
      setError('');
      setReview(draft);
      focus('roadmap-review');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Check the required fields.';
      const path = /^roadmap\.(horizons|quarters)\[(\d+)\]\./.exec(message);
      if (path) {
        const group = path[1] as Group;
        const index = Number(path[2]);
        setError(message.replace(path[0], singular[group] + ' ' + (index + 1) + ' · ').replace(/goals\[(\d+)\]/, (_, n) => 'goal ' + (Number(n) + 1)));
        setSelected({ group, index });
        const goal = /\.goals\[(\d+)\]/.exec(message);
        focus(goal ? 'goal-' + goal[1] : message.includes('.theme') ? 'quarter-theme' : message.includes('.summary') ? 'milestone-summary' : 'milestone-label');
      } else {
        setError(message.replace('roadmap.vision', 'Vision'));
        select(null);
      }
    }
  }

  async function loadFile(input: HTMLInputElement) {
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    setBusy(true);
    try {
      if (chosen.size > IMPORT_LIMIT) throw new Error('Choose a file under 512 KB.');
      setReview(importRoadmap(await chosen.text()));
      setError('');
      if (!blocked) setResult(null);
      focus('roadmap-review');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not read the file. Your draft is unchanged.');
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!review || !dirty || blocked || busy) return;
    setBusy(true);
    try {
      const outcome = await save(base.updatedAt, review);
      setResult(outcome);
      if (outcome.status === 'saved') {
        setBase({ roadmap: review, updatedAt: outcome.updatedAt });
        setDraft(review);
        setSelected(null);
        setReview(null);
      }
    } catch {
      setResult({ status: 'unknown' });
    } finally {
      setBusy(false);
      focus('roadmap-result');
    }
  }

  const href = '/projects/' + slug;
  const choices = groups.flatMap((group) => draft[group].map((row, index) => ({
    group, index, key: group + index, label: row.label || singular[group] + ' ' + (index + 1),
  })));
  const active = selected ? selected.group + selected.index : 'vision';

  return (
    <form id={formId} onSubmit={(e) => e.preventDefault()} className={styles.editor}>
      <ContentTitle title={review ? 'Roadmap preview' : 'Edit roadmap'} sub={name} actions={<>
        {!review ? <>
          <input ref={file} type="file" hidden accept=".json,application/json" aria-label="Roadmap JSON" onChange={(e) => void loadFile(e.currentTarget)} />
          <button type="button" className="td-btn" disabled={busy} onClick={() => file.current?.click()}>Import JSON</button>
        </> : null}
        <button type="button" className="td-btn" disabled={busy} onClick={() => download(shown)}>Download JSON</button>
      </>} />

      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {result?.status === 'saved' ? (
        <p id="roadmap-result" tabIndex={-1} role="status" className={styles.saved}>Roadmap saved. <Link href={href}>View project</Link></p>
      ) : result ? (
        <p id="roadmap-result" tabIndex={-1} role="alert" className={styles.error}>
          {failures[result.status]}{' '}
          {result.status === 'conflict' || result.status === 'unknown' ? (
            <><a href={href} target="_blank" rel="noopener noreferrer">Check saved roadmap in a new tab</a>.{' '}</>
          ) : null}
          {blocked ? <>Download your draft before you <a href={href + '/settings/roadmap'}>reload the roadmap</a>.</> : null}
        </p>
      ) : null}
      <fieldset disabled={busy} className={styles.content}>
        {review ? (
          <>
            <div className={styles.toolbar} id="roadmap-review" tabIndex={-1}>
              <p>{imported ? 'Review the imported file.' : 'Review your changes.'} Saving replaces the vision, goals and quarters. Quests and waves stay as they are.</p>
              <div className={styles.actions}>
                {imported ? <button type="button" className="td-btn" onClick={() => { setReview(null); focus('preview-button'); }}>Cancel import</button> : null}
                <button type="button" className="td-btn" onClick={() => {
                  if (imported) { change(review); setSelected(null); }
                  setReview(null);
                  focus('preview-button');
                }}>Edit draft</button>
                <button type="button" className="td-btn td-btn-primary" disabled={!dirty || Boolean(blocked)} onClick={() => void publish()}>{busy ? 'Saving…' : 'Save roadmap'}</button>
              </div>
            </div>
            <HumanRoadmap projectSlug={slug} roadmap={review} plans={[]} available={new Set()} />
          </>
        ) : (
          <div className={styles.grid}>
            <nav aria-label="Roadmap sections" className={styles.outline}>
              <select className={'td-input ' + styles.jump} aria-label="Edit section" value={active}
                onChange={(event) => select(choices.find((x) => x.key === event.target.value) ?? null)}>
                <option value="vision">Vision</option>
                {choices.map((c) => <option key={c.key} value={c.key}>{singular[c.group]} {c.index + 1} · {c.label}</option>)}
              </select>
              <button className={styles.pick} type="button" aria-current={!selected ? 'true' : undefined} onClick={() => select(null)}>Vision</button>
              {groups.map((group) => <div className={styles.group} key={group}>
                <p>{group === 'horizons' ? 'Long-term goals' : 'Quarters'} <span>{draft[group].length} / {limits[group]}</span></p>
                {choices.filter((c) => c.group === group).map((c) =>
                  <button type="button" key={c.key} aria-current={active === c.key ? 'true' : undefined} className={styles.pick} onClick={() => select(c)}>{c.label}</button>
                )}
                <button type="button" className={styles.add} disabled={draft[group].length >= limits[group]} onClick={() => add(group)}>
                  <Icon name="plus" size={13} /> Add {singular[group].toLowerCase()}
                </button>
              </div>)}
            </nav>

            <div className={styles.sheet}>
              <div hidden={Boolean(selected)}>
                <h2><label htmlFor="project-vision">Vision</label></h2>
                <p id="vision-hint" className={styles.hint}>What will people be able to do if this project succeeds?</p>
                <textarea id="project-vision" name="vision" rows={7} className="td-input" value={draft.vision}
                  aria-describedby="vision-hint vision-count" onChange={(e) => change({ ...draft, vision: e.target.value })} />
                <p className={styles.count} id="vision-count" data-over={[...draft.vision].length > limits.vision}>{[...draft.vision].length} / {limits.vision}</p>
              </div>
              {selected && entry ? (
                <div className={styles.fields}>
                  <div className={styles.row}>
                    <h2>{singular[selected.group]} {selected.index + 1}</h2>
                    <div className={styles.actions}>
                      <button type="button" className="td-btn" disabled={!selected.index} onClick={() => move(-1)}>Move up</button>
                      <button type="button" className="td-btn" disabled={selected.index === draft[selected.group].length - 1} onClick={() => move(1)}>Move down</button>
                    </div>
                  </div>
                  <label className="td-label">{selected.group === 'quarters' ? 'Quarter label' : 'Time horizon'}
                    <input id="milestone-label" className="td-input" placeholder={selected.group === 'quarters' ? 'Q1 2027' : '3 years'} value={entry.label} onChange={(e) => update({ label: e.target.value })} />
                  </label>
                  {quarter ? <div className={styles.pair}>
                    <label className="td-label">Theme<input id="quarter-theme" className="td-input" value={quarter.theme} onChange={(e) => update({ theme: e.target.value })} /></label>
                    <label className="td-label">Status
                      <select className="td-input" value={quarter.status} onChange={(e) => update({ status: e.target.value as ProjectRoadmapQuarterStatus })}>
                        {PROJECT_ROADMAP_QUARTER_STATUSES.map((status) => <option value={status} key={status}>{status[0]!.toUpperCase() + status.slice(1)}</option>)}
                      </select>
                    </label>
                  </div> : null}
                  <label className="td-label">Summary{quarter ? ' (optional)' : ''}
                    <textarea id="milestone-summary" rows={3} className="td-input" value={entry.summary} onChange={(e) => update({ summary: e.target.value })} />
                  </label>
                  <div className={styles.goals}>
                    <h3>Goals</h3>
                    {entry.goals.map((goal, i) => <div key={i} className={styles.goal}>
                      <textarea className="td-input" id={'goal-' + i} aria-label={'Goal ' + (i + 1)} value={goal} rows={2} onChange={(e) => update({ goals: entry.goals.map((text, n) => i === n ? e.target.value : text) })} />
                      <button className="td-btn" type="button" aria-label={'Remove goal ' + (i + 1)} onClick={() => {
                        update({ goals: entry.goals.filter((_, n) => n !== i) });
                        focus('add-goal');
                      }}>Remove</button>
                    </div>)}
                    <button className={styles.add} type="button" id="add-goal" disabled={entry.goals.length >= limits.goals} onClick={() => {
                      update({ goals: [...entry.goals, ''] });
                      focus('goal-' + entry.goals.length);
                    }}><Icon name="plus" size={13} /> Add goal</button>
                  </div>
                  <button className={'td-btn td-btn-danger ' + styles.remove} type="button" onClick={() => move(0)}>Remove {singular[selected.group].toLowerCase()}</button>
                </div>
              ) : null}
              <div className={styles.footer}>
                <p>{dirty ? 'Unsaved changes' : 'Quests and waves are managed separately.'}</p>
                <button type="button" id="preview-button" className="td-btn td-btn-primary" onClick={preview}>Preview roadmap <Icon name="arrow-right" size={15} /></button>
              </div>
            </div>
          </div>
        )}
      </fieldset>
    </form>
  );
}
