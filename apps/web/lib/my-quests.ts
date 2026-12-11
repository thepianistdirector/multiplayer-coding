import { isDomainError } from '@multiplayer/domain';
import type { AppContract, ClaimedQuest, GauntletPullView } from '@multiplayer/server';
import type { Tone } from '../components/tanduna/labels';

/** One link and the current Gauntlet verdict for that pull request. */
export interface QuestPullSummary {
  number: number;
  htmlUrl: string;
  state: GauntletPullView['pullState'];
  verdict: { label: string; tone: Tone };
}

export interface MyQuestRow extends ClaimedQuest {
  /** Empty means no pull request yet. A failed read is a separate state. */
  pulls: QuestPullSummary[] | 'unavailable';
}

export function verdictOf(pull: GauntletPullView): { label: string; tone: Tone } {
  if (pull.status === 'PASSED') return { label: 'Gauntlet passed', tone: 'success' };
  if (pull.status === 'BOUNCED') return { label: 'Bounced', tone: 'danger' };
  return { label: 'Gauntlet checking', tone: 'muted' };
}

export function questPulls(pulls: readonly GauntletPullView[]): QuestPullSummary[] {
  // Pull numbers grow with creation; a local re-evaluation of an older one must not replace it.
  return [...pulls].sort((a, b) => b.number - a.number).map((pull) => ({
    number: pull.number,
    htmlUrl: pull.htmlUrl,
    state: pull.pullState,
    verdict: verdictOf(pull),
  }));
}

/**
 * Every quest the person holds or held, newest pull request first. A quest that turned
 * unreadable since it was listed is dropped; any other failed read marks only its own row.
 */
export async function loadMyQuests(app: Pick<AppContract, 'listClaimedQuests' | 'getQuestGauntlet'>, userId: string): Promise<MyQuestRow[]> {
  const quests = await app.listClaimedQuests(userId);
  const rows = await Promise.all(
    quests.map(async (quest): Promise<MyQuestRow | null> => {
      try {
        return { ...quest, pulls: questPulls((await app.getQuestGauntlet(quest.projectSlug, quest.taskId, userId)).pulls) };
      } catch (error) {
        if (isDomainError(error) && error.code === 'NOT_FOUND') return null;
        return { ...quest, pulls: 'unavailable' };
      }
    }),
  );
  return rows.filter((row): row is MyQuestRow => row !== null);
}
