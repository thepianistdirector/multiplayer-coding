'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { isFrameworkControlError } from '../../lib/conversation-form';
import type { PollAnalysisDraftResult } from '../../lib/poll-analysis-draft';
import {
  initialProposalAnalysisValues,
  transferGeneratedAnalysis,
  type ProposalAnalysisFormValues,
  type ProposalAnalysisOptionContext,
  type ProposalAnalysisOptionField,
} from '../../lib/proposal-analysis-form';

type ReadyDraft = Extract<PollAnalysisDraftResult, { status: 'ready' }>;
const FIELDS: Array<[ProposalAnalysisOptionField, string]> = [
  ['tokenMin', 'Low tokens'], ['tokenMax', 'High tokens'],
  ['tokenBasis', 'Token estimate basis'], ['tokenSource', 'Token estimate source'],
  ['developerMin', 'Low developer minutes'], ['developerMax', 'High developer minutes'],
  ['developerBasis', 'Developer estimate basis'], ['developerSource', 'Developer estimate source'],
  ['risks', 'Risks, one per line'],
];
const ADVISORY_FIELDS = ['explanation', 'source', 'model', 'provenance'] as const;
function range(min: string, max: string) { return min === '' && max === '' ? 'Unknown' : `${min || '?'}–${max || '?'}`; }

export function PollAnalysisDraftReview({ outcome, saved, current, options, projectSlug, proposalId, revision, blocked, onTransfer, readCurrentRevision }: {
  outcome: ReadyDraft;
  saved: ProposalAnalysisFormValues;
  current: ProposalAnalysisFormValues;
  options: ProposalAnalysisOptionContext[];
  projectSlug: string;
  proposalId: string;
  revision: number;
  blocked: boolean;
  onTransfer(values: ProposalAnalysisFormValues): void;
  readCurrentRevision(): Promise<{ revision: number; optionKeys: string[]; canEdit: boolean }>;
}) {
  const [edited, setEdited] = useState(() => initialProposalAnalysisValues(outcome.proposalRevision, outcome.draft.options, outcome.draft.advisory));
  const [selected, setSelected] = useState<string[]>([]);
  const [useRecommendation, setUseRecommendation] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);
  const currentRef = useRef(current);
  const blockedRef = useRef(blocked);
  useEffect(() => { blockedRef.current = blocked; }, [blocked]);
  useEffect(() => { currentRef.current = current; }, [current]);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const prefix = useId();
  const compatibility = transferGeneratedAnalysis(current, edited, [], false, outcome, { projectSlug, proposalId, revision, options });
  const canTransfer = !checking && !blocked && compatibility.ok && (selected.length > 0 || useRecommendation);
  const transfer = async () => {
    if (!canTransfer) return;
    setChecking(true);
    try {
      const fresh = await readCurrentRevision();
      if (!activeRef.current) return;
      if (blockedRef.current) {
        setNotice({ error: true, message: 'Wait for the current save to finish before transferring. Your entries are kept.' });
        return;
      }
      if (!fresh.canEdit || fresh.revision !== revision || fresh.optionKeys.length !== options.length || fresh.optionKeys.some((key, index) => key !== options[index]?.key)) {
        setNotice({ error: true, message: 'The proposal changed or voting opened. Reload the poll before transferring. Your editor entries are kept.' });
        return;
      }
      const result = transferGeneratedAnalysis(currentRef.current, edited, selected, useRecommendation, outcome, { projectSlug, proposalId, revision, options });
      if (!result.ok) setNotice({ error: true, message: result.message });
      else {
        onTransfer(result.values);
        setNotice({ error: false, message: 'Selected analysis transferred to the editor. Review it below, then choose Save analysis.' });
      }
    } catch (error) {
      if (!activeRef.current) return;
      if (isFrameworkControlError(error)) throw error;
      setNotice({ error: true, message: 'The current proposal could not be confirmed. Your draft and editor entries are kept. Try again.' });
    } finally {
      if (activeRef.current) {
        setChecking(false);
        requestAnimationFrame(() => noticeRef.current?.focus());
      }
    }
  };
  const recommendationLabel = (key: string) => options.find((option) => option.key === key)?.label ?? key;
  return (
    <fieldset disabled={checking} aria-label="Generated analysis review" className="grid min-w-0 gap-4 p-4">
      <p className="td-hint">Compare saved analysis with generated values. Select only what you want to transfer; your other editor entries are kept. Transfer does not save.</p>
      <p className="td-hint break-words">Response {outcome.draft.responseId} · Model {outcome.draft.model} · Saved revision {outcome.proposalRevision}</p>
      {!compatibility.ok || blocked ? <p role="alert" className="td-notice" data-tone="danger">{!compatibility.ok ? compatibility.message : 'The current save is pending or the proposal changed. Resolve it before transferring a draft.'}</p> : null}
      {options.map((option, index) => {
        const generated = edited.options.find((item) => item.key === option.key);
        const original = saved.options[index];
        if (!generated || !original) return null;
        const accepted = selected.includes(option.key);
        return (
          <section key={option.key} className="td-box grid min-w-0 gap-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={accepted} onChange={(event) => setSelected((keys) => event.target.checked ? [...keys, option.key] : keys.filter((key) => key !== option.key))} />
              <span>Transfer analysis for {option.label}</span>
            </label>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0 break-words">
                <h3 className="td-label">Saved</h3>
                <p>Tokens: {range(original.tokenMin, original.tokenMax)}</p>
                <p className="td-hint">{original.tokenBasis} {original.tokenSource}</p>
                <p>Developer minutes: {range(original.developerMin, original.developerMax)}</p>
                <p className="td-hint">{original.developerBasis} {original.developerSource}</p>
                <p className="whitespace-pre-wrap">Risks: {original.risks || 'None recorded'}</p>
              </div>
              <div className="min-w-0 break-words">
                <h3 className="td-label">Generated · editable when selected</h3>
                {FIELDS.map(([field, label]) => (
                  <div className="td-field" key={field}>
                    <label className="td-label" htmlFor={`${prefix}-${index}-${field}`}>{label}</label>
                    <textarea id={`${prefix}-${index}-${field}`} className="td-input w-full" rows={field === 'risks' ? 3 : 1} disabled={!accepted} value={generated[field]} placeholder={field.endsWith('Min') || field.endsWith('Max') ? 'Unknown' : undefined} onChange={(event) => setEdited((value) => ({ ...value, options: value.options.map((entry) => entry.key === option.key ? { ...entry, [field]: event.target.value } : entry) }))} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      })}
      <section className="td-box grid min-w-0 gap-3">
        <h3 className="td-label">Recommendation</h3>
        <p>Saved: {saved.advisory.mode === 'none' ? 'None' : recommendationLabel(saved.advisory.recommendedOptionKey)}</p>
        {saved.advisory.mode === 'saved' ? <p className="td-hint break-words">{saved.advisory.explanation} · {saved.advisory.source} · {saved.advisory.model} · {saved.advisory.provenance}</p> : null}
        <label className="flex items-start gap-2"><input type="checkbox" checked={useRecommendation} onChange={(event) => setUseRecommendation(event.target.checked)} /><span>{outcome.draft.advisory ? 'Transfer generated recommendation' : 'Use generated result: no recommendation'}</span></label>
        {outcome.draft.advisory ? (
          <>
            <label className="td-label" htmlFor={`${prefix}-recommendation`}>Generated recommendation</label>
            <select id={`${prefix}-recommendation`} className="td-input" disabled={!useRecommendation} value={edited.advisory.recommendedOptionKey} onChange={(event) => setEdited((value) => ({ ...value, advisory: { ...value.advisory, recommendedOptionKey: event.target.value } }))}>
              {options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
            {ADVISORY_FIELDS.map((field) => <div key={field} className="td-field"><label className="td-label capitalize" htmlFor={`${prefix}-advisory-${field}`}>{field}</label><textarea id={`${prefix}-advisory-${field}`} className="td-input" disabled={!useRecommendation} value={edited.advisory[field]} onChange={(event) => setEdited((value) => ({ ...value, advisory: { ...value.advisory, [field]: event.target.value } }))} /></div>)}
          </>
        ) : null}
      </section>
      <details className="td-box break-words">
        <summary>Generated reasoning and response details</summary>
        <p className="whitespace-pre-wrap">{outcome.draft.conclusion}</p>
        <ul>{outcome.draft.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul>
        <p>Generated at {new Date(outcome.draft.generatedAt).toLocaleString('en-US', { timeZone: 'UTC' }) + ' UTC'}</p>
        <p>{outcome.draft.usage ? `Provider-reported analysis usage: ${outcome.draft.usage.inputTokens} input, ${outcome.draft.usage.outputTokens} output, ${outcome.draft.usage.totalTokens} total tokens.` : 'Provider-reported analysis usage is unknown.'}</p>
        <p className="td-hint">Response details stay in this review. The editor saves selected estimates, risks and recommendation provenance.</p>
      </details>
      <button type="button" className="td-btn td-btn-primary justify-self-start" disabled={!canTransfer} onClick={transfer}>{checking ? 'Checking saved proposal…' : 'Transfer selected to editor'}</button>
      {notice ? <p ref={noticeRef} tabIndex={-1} role={notice.error ? 'alert' : 'status'} className="td-notice outline-none" data-tone={notice.error ? 'danger' : undefined}>{notice.message}</p> : null}
    </fieldset>
  );
}
