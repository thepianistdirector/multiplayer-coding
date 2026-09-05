import type { PollAdvisoryInput } from '@multiplayer/domain';
import { Tag } from './Tag';

/**
 * A saved recommendation shown with its recorded source and method.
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
        <Tag tone="muted">Advisory</Tag>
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
