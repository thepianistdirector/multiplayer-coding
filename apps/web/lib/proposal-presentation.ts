/**
 * Presentation-only wording for the Proposals routes. Pure functions over saved
 * status and the actual scoped task publication: nothing here reads data,
 * widens who may act, or infers publication or completion from approval alone.
 */

/** One orientation sentence for a populated list: what a visitor can do, without promising a vote. */
export const PROPOSAL_LIST_ORIENTATION =
  'Open a proposal to compare options, discuss the decision and check voting eligibility.';

export type PublicationStatus = 'SUBMITTED' | 'REVIEWED' | 'PUBLISHED' | 'REJECTED' | 'WITHDRAWN';

/** What happens next, from status alone. Approval branches on the actual publication below. */
const NEXT_LINE: Record<string, string> = {
  DRAFT: 'The author opens it for discussion.',
  DISCUSSION: 'A maintainer opens voting.',
  VOTING: 'A maintainer records the decision.',
  DECIDED_APPROVED: 'A maintainer turns it into a quest.',
  DECIDED_REJECTED: 'Nothing further.',
  DEFERRED: 'A maintainer resumes or closes it.',
  IMPLEMENTING: 'Review on GitHub.',
  DELIVERED: 'Nothing further.',
  SUPERSEDED: 'Follow the replacing proposal.',
  CANCELLED: 'Nothing further.',
};

export type ProposalNextStep =
  /** The scoped publication is PUBLISHED: the tasks exist on the public roadmap. */
  | { kind: 'published'; text: string; href: string; label: 'Roadmap' }
  /** Every other state keeps a plain sentence; approval without publication keeps the conversion wording. */
  | { kind: 'text'; text: string };

export function isPublishedPlan(publicationStatus: PublicationStatus | null): boolean {
  return publicationStatus === 'PUBLISHED';
}

/**
 * The Next line for the Decision list. Publication is derived only from the
 * actual scoped publication status, never from DECIDED_APPROVED alone, and no
 * wording claims that implementation happened.
 */
export function proposalNextStep(input: {
  status: string;
  publicationStatus: PublicationStatus | null;
  slug: string;
}): ProposalNextStep {
  const { status, publicationStatus, slug } = input;
  if (status === 'DECIDED_APPROVED' && publicationStatus !== null) {
    if (isPublishedPlan(publicationStatus)) {
      return { kind: 'published', text: 'Read the published quests.', href: `/projects/${slug}/roadmap`, label: 'Roadmap' };
    }
    return { kind: 'text', text: `The linked quest plan is ${publicationStatus.toLowerCase()}; its quests are not published.` };
  }
  return { kind: 'text', text: NEXT_LINE[status] ?? 'Nothing further.' };
}

/** Explanation under the linked publication box: prospective before publication, factual after it. */
export function publicationBoxText(input: { optionLabel: string; optionKey: string; publicationStatus: PublicationStatus }): string {
  const option = `${input.optionLabel} (${input.optionKey})`;
  if (isPublishedPlan(input.publicationStatus)) {
    return `This frozen quest set implements ${option}. Its quests are published.`;
  }
  if (input.publicationStatus === 'WITHDRAWN') {
    return `This frozen quest set was submitted for ${option} and then withdrawn. Its poll and quests are closed.`;
  }
  return `This frozen quest set implements ${option}. A recorded passing review is required before voting. Approval of this exact option publishes the quests.`;
}

/** Body length past which the options and discussion sit more than a screen below the heading. */
export const LONG_BODY_CHARS = 1500;

export function hasLongProposalContent(input: { body: string; hasPublication: boolean }): boolean {
  return input.hasPublication || input.body.trim().length > LONG_BODY_CHARS;
}

export type ProposalAnchor = { href: string; label: 'Ballot' | 'Options' | 'Plan' | 'Discuss' };

/**
 * At most three one-word in-page links to existing focusable section ids, only
 * when the content between the heading and those sections is long. "Plan" is
 * offered only when a frozen task plan is actually attached.
 */
export function proposalAnchors(input: {
  phase: 'before' | 'open' | 'closed';
  long: boolean;
  hasPublication?: boolean;
}): ProposalAnchor[] {
  if (!input.long) return [];
  const anchors: ProposalAnchor[] = [{ href: '#poll-title', label: input.phase === 'open' ? 'Ballot' : 'Options' }];
  if (input.hasPublication) anchors.push({ href: '#plan-title', label: 'Plan' });
  anchors.push({ href: '#discuss-title', label: 'Discuss' });
  return anchors;
}

/**
 * One-word note beside the maintainer "Decision" disclosure naming what the act
 * inside concerns, from saved state only: Voting (it can be opened), Plan (a
 * task plan is the next thing), Record (a decision can be recorded), Draft (a
 * task draft can be created). Empty when nothing is due; the forms inside keep
 * their full, explicit labels.
 */
export function maintainerDecisionNote(input: {
  status: string;
  hasPublication: boolean;
  votingCanOpen: boolean;
}): string {
  switch (input.status) {
    case 'DISCUSSION':
      return input.votingCanOpen ? 'Voting' : 'Plan';
    case 'VOTING':
      return 'Record';
    case 'DECIDED_APPROVED':
      return input.hasPublication ? 'Plan' : 'Draft';
    default:
      return '';
  }
}
