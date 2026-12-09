import type { AppContract, ClaimedQuest, GauntletPullView } from '@multiplayer/server';
import type { Tone } from '../components/tanduna/labels';

/** The pull request a quest row shows: the one GitHub changed last, with its Gauntlet verdict. */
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
  const latest = [...pulls].sort((a, b) => b.updatedAt - a.updatedAt || b.number - a.number)[0];
  return latest ? { number: latest.number, htmlUrl: latest.htmlUrl, state: latest.pullState, verdict: verdictOf(latest) } : null;
}

/** Every quest the person holds or held, each with its latest pull request; a failed read marks only its own row. */
export async function loadMyQuests(app: Pick<AppContract, 'listClaimedQuests' | 'getQuestGauntlet'>, userId: string): Promise<MyQuestRow[]> {
  const quests = await app.listClaimedQuests(userId);
  return Promise.all(
    quests.map(async (quest) => ({
      ...quest,
      pull: await app.getQuestGauntlet(quest.projectSlug, quest.taskId, userId).then(
        (view) => latestPull(view.pulls),
        () => 'unavailable' as const,
      ),
    })),
  );
}
