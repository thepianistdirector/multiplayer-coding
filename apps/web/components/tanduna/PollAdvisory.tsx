import type { PollAdvisoryInput } from '@multiplayer/domain';
import { Tag } from './Tag';

/**
 * A recommendation the proposal's author recorded with the proposal. It is shown
 * with its source and method, and never as something generated on this page.
 */
export function PollAdvisory({
  advisory,
  recommendedLabel,
}: {
  advisory: PollAdvisoryInput;
  recommendedLabel: string;
}) {
  return (
    <div className="td-box">
      <div className="td-tags">
        <p className="td-box-title">Saved recommendation</p>
        <Tag tone="muted">Author input</Tag>
      </div>
      <p className="mt-2 text-[14px] text-[var(--text-primary)]">
        Recommends <b className="font-medium">{recommendedLabel}</b>
      </p>
      <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-[var(--text-body)]">
        {advisory.explanation}
      </p>
      <dl className="td-kv mt-3">
        <dt>Source</dt>
        <dd>{advisory.source}</dd>
        <dt>Method</dt>
        <dd>{advisory.model}</dd>
        <dt>Analysis</dt>
        <dd>{advisory.provenance}</dd>
      </dl>
    </div>
  );
}
