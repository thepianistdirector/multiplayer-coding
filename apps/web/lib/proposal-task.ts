import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';

type Decision = { id: string; title: string; body: string; status: string; approvedOptionKey?: string | null };
type Alternative = { key: string; label: string; explanation: string };

export function canConvertProposalDecision(proposal: Decision, options: readonly Alternative[]): boolean {
  if (proposal.status !== 'DECIDED_APPROVED') return false;
  if (proposal.approvedOptionKey) return options.some((option) => option.key === proposal.approvedOptionKey);
  return options.length === 2 && options.some((option) => option.key === 'yes') && options.some((option) => option.key === 'no');
}

function savedText(value: string): string {
  const fence = '`'.repeat(Math.max(3, ...[...value.matchAll(/`+/g)].map((match) => match[0].length + 1)));
  return `${fence}text\n${value}\n${fence}`;
}

/** Start an editable draft; poll estimates/advice do not become execution requirements. */
export function taskDraftFromProposalDecision(proposal: Decision, options: readonly Alternative[]): TaskRevisionFields {
  if (!canConvertProposalDecision(proposal, options)) {
    throw new DomainError('INVALID_STATE', 'This comparison has no recorded approved alternative. Author a new quest draft explicitly.');
  }
  const chosen = options.find((option) => option.key === proposal.approvedOptionKey);
  return {
    title: proposal.title,
    goal: proposal.title,
    body: [
      proposal.body,
      '## Recorded maintainer decision',
      `Source poll: ${proposal.id}`,
      chosen
        ? `### Selected alternative\n\n${savedText(`${chosen.key}: ${chosen.label}`)}\n\n### Saved alternative explanation\n\n${savedText(chosen.explanation)}`
        : 'No selected alternative was recorded for this binary poll.',
      '## Draft preparation\n\nThe maintainer must author acceptance criteria and confirm any repository, paths, validation commands, and expected artifact before submitting this draft for review.',
    ].join('\n\n'),
    acceptanceCriteria: [],
    repositoryId: null,
    baseSha: null,
    allowedPaths: [],
    prohibitedPaths: [],
    requiredCommands: [],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: [],
    expectedArtifactType: null,
  };
}
