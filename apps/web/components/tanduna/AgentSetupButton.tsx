import { AGENT_SETUP_BRIEF } from '../../lib/agent-setup-brief';
import { CopyTextButton } from './CopyTextButton';

export function AgentSetupButton({ className = 'td-btn td-btn-primary' }: { className?: string } = {}) {
  return (
    <div className="mt-3">
      <CopyTextButton
        className={className}
        text={AGENT_SETUP_BRIEF}
        label="Copy setup for my agent"
        success="Copied. Paste it into your agent"
      />
    </div>
  );
}
