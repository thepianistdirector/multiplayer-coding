import type { TaskModelOption, TaskModelRequirement } from '@multiplayer/server';
import { Icon } from './Icon';
import { Tag } from './Tag';

/** Known model ids read as product names; anything else is shown as saved. */
const MODEL_NAMES: Record<string, string> = {
  'gpt-6-astra': 'GPT-6 Astra',
  'gpt-5.6-sol': 'GPT-5.6 Sol',
  'claude-fable-5-1': 'Claude Fable 5.1',
  'claude-opus-5': 'Claude Opus 5',
  'claude-sonnet-5': 'Claude Sonnet 5',
  'gemini-3-pro': 'Gemini 3 Pro',
};

const PROVIDER_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
};

function own(table: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

export function modelName(option: Pick<TaskModelOption, 'model'>): string {
  return own(MODEL_NAMES, option.model) ?? option.model;
}

export function providerName(provider: string): string {
  return own(PROVIDER_NAMES, provider.toLowerCase()) ?? provider;
}

/** One allowed model as a short chip: name, then the minimum effort when set. */
export function ModelChip({ option }: { option: TaskModelOption }) {
  return (
    <span className="td-model-chip" title={`${providerName(option.provider)} · ${option.model}`}>
      <Icon name="sparkle" size={11} />
      <span>{modelName(option)}</span>
      {option.minEffort ? <span className="td-model-effort">{option.minEffort}+</span> : null}
    </span>
  );
}

/** Compact requirement for list rows: first model, then "+N". */
export function ModelChips({ requirement, max = 2 }: { requirement: TaskModelRequirement | null; max?: number }) {
  if (!requirement || requirement.allowed.length === 0) return null;
  const shown = requirement.allowed.slice(0, max);
  const rest = requirement.allowed.length - shown.length;
  return (
    <span className="td-model-chips">
      {shown.map((option, index) => (
        <ModelChip key={`${index}:${option.provider}:${option.model}`} option={option} />
      ))}
      {rest > 0 ? <Tag tone="muted" dot={false}>{`+${rest}`}</Tag> : null}
    </span>
  );
}

/**
 * The requirement in full: every allowed model on its own row, then the note.
 * The single column is `minmax(0, 1fr)` and the wrapper is `min-w-0` so the
 * list and note size to their container, not to their min-content; an unbroken
 * saved reference in the note wraps (`overflow-wrap: anywhere` is inherited)
 * instead of widening the roadmap. Nothing is clipped or shortened.
 */
export function ModelRequirementList({ requirement }: { requirement: TaskModelRequirement }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 [overflow-wrap:anywhere]">
      <ul className="td-model-list">
        {requirement.allowed.map((option, index) => (
          <li key={`${index}:${option.provider}:${option.model}`}>
            <span className="td-model-name">
              <Icon name="sparkle" size={12} />
              {modelName(option)}
            </span>
            <span className="td-model-meta">
              {providerName(option.provider)}
              {option.minEffort ? ` · effort ${option.minEffort} or higher` : ''}
            </span>
          </li>
        ))}
      </ul>
      {requirement.note ? <p className="td-more !mt-0">{requirement.note}</p> : null}
    </div>
  );
}

/** Native disclosure works with keyboard, touch and assistive technology. */
export function ModelInstructionHelp() {
  return <details className="td-details mt-2">
    <summary>About model instructions</summary>
    <div className="td-details-body">The maintainer’s model and effort instructions are included in the brief. Tanduna does not yet verify which model ran the work.</div>
  </details>;
}
