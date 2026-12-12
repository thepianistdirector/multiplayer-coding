import { useEffect, useRef, useState } from 'react';
import {
  matchesPreview, questEdits, waveEdits, waveLocked,
  type Plan, type Problem, type ReadResult, type Receipt, type Request, type ReviewResult, type SaveResult,
} from '../../lib/plan-editor';
import { ChangeList, QuestFields, SavedValues, WaveFields, type QuestValues, type Target, type WaveValues } from './PlanFields';
import styles from './PlanEditor.module.css';

export type PlanActions = {
  read: () => Promise<ReadResult>;
  review: (input: Request) => Promise<ReviewResult>;
  save: (input: Receipt) => Promise<SaveResult>;
};

type Props = PlanActions & {
  plan: Plan;
  slug: string;
  target: Target;
  close: () => void;
  updated: (plan: Plan, message: string) => void;
};

const explain = (p: Problem) => {
  switch (p.status) {
    case 'invalid': return p.message;
    case 'paused': return 'Saving is paused. You can still preview your edits.';
    case 'conflict': return 'The plan changed. Compare your draft with the latest plan before making a new edit.';
    case 'unavailable': return 'This plan is no longer available to this account.';
    case 'unknown': return 'The plan could not be loaded. Try reading it again.';
  }
};

type Checked = Extract<ReviewResult, { status: 'preview' }> & { receipt: Receipt };

export function PlanChange({ plan, slug, target, close, updated, read, review, save }: Props) {
  const original = target.kind === 'quest' ? target.quest : null;
  const wave = target.kind === 'wave' ? target.wave : null;
  const locked = original ? !original.editable : Boolean(wave && waveLocked(plan).has(wave.key));
  const heading = original ? original.title : wave?.name ?? 'Add wave';
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const running = useRef(false);
  const sequence = useRef(0);
  const [quest, setQuest] = useState<QuestValues>({ waveKey: original?.waveKey ?? null, links: original?.dependsOnQuestIds ?? [] });
  const [values, setValues] = useState<WaveValues>(wave ?? {
    key: target.kind === 'wave' ? target.key : '', name: '', position: plan.waves.length + 1, startsOn: null, endsOn: null,
  });
  const [remove, setRemove] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [busy, setBusy] = useState<'preview' | 'save' | 'read' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [latest, setLatest] = useState<Plan | null>(null);
  const [discard, setDiscard] = useState(false);
  const [readError, setReadError] = useState('');
  const edits = original ? questEdits(original, quest.waveKey, quest.links) : remove
    ? { waves: [{ action: 'remove', key: wave!.key }] }
    : waveEdits(plan.waves, { ...values, name: values.name.trim() });
  const dirty = Boolean(edits && (original || wave || values.name || values.startsOn || values.endsOn));
  // The server accepts an inherited historic link on a move but a replacement list must stand on its own.
  const unavailableLinks = Boolean(edits && 'quests' in edits && edits.quests[0]?.dependsOnQuestIds
    && quest.links.some(id => !plan.quests.some(q => q.questId === id && q.current)));
  const blocked = uncertain || problem?.status === 'conflict' || problem?.status === 'unavailable';

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => { el.close(); };
  }, []);
  useEffect(() => {
    title.current?.focus();
  }, [checked, problem, discard, latest]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function invalidate() {
    sequence.current++;
    setBusy(null);
    setChecked(null);
    setProblem(null);
    setReadError('');
  }
  function dismiss() {
    if (running.current) return;
    if (discard) setDiscard(false);
    else if (dirty) setDiscard(true);
    else close();
  }
  async function inspect() {
    if (busy || blocked || !edits || locked || unavailableLinks) return;
    const id = ++sequence.current;
    const request = Object.freeze({ version: plan.version, edits: JSON.stringify(edits) });
    setBusy('preview');
    setProblem(null);
    const result = await review(request).catch(() => ({ status: 'unknown' as const }));
    if (sequence.current !== id) return;
    setBusy(null);
    if (result.status === 'preview') {
      setChecked({ ...result, canSave: plan.writesEnabled && result.canSave, receipt: Object.freeze({ ...request, digest: result.preview.digest }) });
    } else setProblem(result);
  }

  async function compare(expected?: string) {
    setBusy('read');
    setReadError('');
    const fresh = await read().catch(() => ({ status: 'unknown' as const }));
    if (fresh.status === 'loaded') {
      if (checked && (uncertain || expected) && matchesPreview(fresh.plan, checked.preview)) {
        updated(fresh.plan, expected === fresh.plan.version ? 'Changes saved and verified.' : 'The saved plan matches your preview.');
        return;
      }
      setLatest(fresh.plan);
    } else setReadError(explain(fresh));
    if (expected) setUncertain(true);
  }
  async function checkSaved() {
    if (running.current) return;
    running.current = true;
    await compare();
    running.current = false;
    setBusy(null);
  }
  async function commit() {
    if (running.current || busy || blocked || !checked?.canSave || checked.receipt.edits !== JSON.stringify(edits)) return;
    running.current = true;
    setBusy('save');
    const result = await save(checked.receipt).catch(() => ({ status: 'unknown' as const }));
    if (result.status === 'saved') await compare(result.version);
    else if (result.status === 'unknown') setUncertain(true);
    else {
      setProblem(result);
      if (result.status !== 'conflict') setChecked(null);
    }
    running.current = false;
    setBusy(null);
  }
  const disabled = running.current || blocked;
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={original || wave ? 'plan-change-title plan-change-id' : 'plan-change-title'}
      onCancel={e => { e.preventDefault(); dismiss(); }}>
      <div className={styles.modal}>
        <header className={styles.modalHead}>
          <p className={styles.kicker}>{discard ? 'Unsaved edit' : checked ? 'Review changes' : original ? 'Quest' : 'Wave'}</p>
          <h2 ref={title} id="plan-change-title" aria-describedby={original ? 'plan-change-id' : undefined} tabIndex={-1}>{discard ? 'Leave this edit?' : heading}</h2>
          {original ? <code id="plan-change-id" className={styles.id}>{original.questId}</code> : null}
          {wave ? <span id="plan-change-id" className={styles.id}>Position {wave.position} in the original plan</span> : null}
        </header>
        {discard ? (
          <>
            <p className={styles.body}>Closing discards the draft on this device. It will not undo a change already saved.</p>
            <footer className={styles.foot}>
              <button type="button" className="td-btn" onClick={close}>Discard draft</button>
              <button type="button" className="td-btn td-btn-primary" onClick={() => setDiscard(false)}>Keep editing</button>
            </footer>
          </>
        ) : (
          <>
            <div className={styles.body}>
              {problem ? <p className={styles.notice} role="alert">{explain(problem)}</p> : null}
              {uncertain ? <p className={styles.notice} role="alert">We couldn’t confirm the current plan. Check it before making another change.</p> : null}
              {readError ? <p className={styles.notice} role="alert">{readError}</p> : null}
              {latest ? <>
                <p className={styles.notice} role="status">Compare the saved values with this draft. Opening the latest plan discards the draft.</p>
                <SavedValues target={target} plan={latest} originalWaves={plan.waves} preview={checked?.preview ?? null} />
              </> : null}
              {checked ? (
                <>
                  {!checked.canSave ? <p className={styles.notice}>Saving is paused. Reload the plan when saving resumes.</p> : null}
                  {latest ? <p className={styles.kicker}>Your preview</p> : null}
                  <ChangeList preview={checked.preview} plan={plan} />
                  {!blocked ? <p className={styles.hint}>Only these changes will be saved. Quest text, claims and earlier reviews stay intact.</p> : null}
                </>
              ) : (
                <form id="plan-draft" onSubmit={e => { e.preventDefault(); void inspect(); }}>
                  <fieldset className={styles.fields} disabled={disabled}>
                    {unavailableLinks ? <p role="alert" className={styles.notice}>Remove the missing or replaced links to change the prerequisite list. Moving the quest alone keeps the original links.</p> : null}
                    {original ? <QuestFields slug={slug} plan={plan} quest={original} values={quest}
                      edit={q => { invalidate(); setQuest(q); }} /> : (
                      <WaveFields plan={plan} wave={wave} values={values} edit={v => { invalidate(); setValues(v); }}
                        remove={remove} toggle={() => { invalidate(); setRemove(!remove); }} />
                    )}
                  </fieldset>
                </form>
              )}
            </div>
            <footer className={styles.foot}>
              {checked && !blocked ? (
                <button className="td-btn" disabled={Boolean(busy)} type="button" onClick={invalidate}>Back to edit</button>
              ) : <button className="td-btn" disabled={busy === 'save' || busy === 'read'} type="button" onClick={dismiss}>{locked ? 'Close' : 'Cancel'}</button>}
              {blocked ? (
                latest ? <button className="td-btn td-btn-primary" type="button" onClick={() => updated(latest, 'Latest plan loaded. Preview any new edit before saving.')}>Open latest plan</button>
                  : <button className="td-btn td-btn-primary" disabled={Boolean(busy)} type="button" onClick={checkSaved}>{busy ? 'Checking…' : 'Check saved plan'}</button>
              ) : checked ? (
                checked.canSave ? <button type="button" className="td-btn td-btn-primary" disabled={Boolean(busy)} onClick={commit}>
                  {busy === 'read' ? 'Verifying…' : busy ? 'Saving…' : 'Save changes'}
                </button> : null
              ) : locked ? null : (
                <button className="td-btn td-btn-primary" type="submit" form="plan-draft" disabled={!edits || unavailableLinks || Boolean(busy) || (!original && !remove && !values.name.trim())}>
                  {busy ? 'Checking…' : 'Preview changes'}
                </button>
              )}
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}
