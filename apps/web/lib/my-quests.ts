import { isDomainError } from '@multiplayer/domain';
import type { AppContract, ClaimedQuest, GauntletPullView } from '@multiplayer/server';
import type { Tone } from '../components/tanduna/labels';

/** The pull request a quest row shows: the newest one opened for the quest, with its Gauntlet verdict. */
export interface QuestPullSummary {
  number: number;
  htmlUrl: string;
  state: GauntletPullView['pullState'];
  verdict: { label: string; tone: Tone };
}

export interface MyQuestRow extends ClaimedQuest {
  /** Null when the quest has no pull request yet; 'unavailable' when it could not be read. */
  pull: QuestPullSummary | null | 'unavailable';
}

export function verdictOf(pull: GauntletPullView): { label: string; tone: Tone } {
  if (pull.status === 'PASSED') return { label: 'Gauntlet passed', tone: 'success' };
  if (pull.status === 'BOUNCED') return { label: 'Bounced', tone: 'danger' };
  return { label: 'Gauntlet checking', tone: 'muted' };
}

export function latestPull(pulls: readonly GauntletPullView[]): QuestPullSummary | null {
  // Pull numbers grow with creation; a local re-evaluation of an older one must not replace it.
  const latest = [...pulls].sort((a, b) => b.number - a.number)[0];
  return latest ? { number: latest.number, htmlUrl: latest.htmlUrl, state: latest.pullState, verdict: verdictOf(latest) } : null;
}

/**
 * Every quest the person holds or held, each with its newest pull request. A quest that turned
 * unreadable since it was listed is dropped; any other failed read marks only its own row.
 */
export async function loadMyQuests(app: Pick<AppContract, 'listClaimedQuests' | 'getQuestGauntlet'>, userId: string): Promise<MyQuestRow[]> {
  const quests = await app.listClaimedQuests(userId);
  const rows = await Promise.all(
    quests.map(async (quest): Promise<MyQuestRow | null> => {
      try {
        return { ...quest, pull: latestPull((await app.getQuestGauntlet(quest.projectSlug, quest.taskId, userId)).pulls) };
      } catch (error) {
        if (isDomainError(error) && error.code === 'NOT_FOUND') return null;
        return { ...quest, pull: 'unavailable' };
      }
    }),
  );
  return rows.filter((row): row is MyQuestRow => row !== null);
}
