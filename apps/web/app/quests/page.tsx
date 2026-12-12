import type { Metadata } from 'next';
import { QuestBoard } from '../../components/tanduna/QuestBoard';
import { currentActor } from '../../lib/actor';
import { navigationViewer } from '../../lib/navigation-viewer';
import { getApp } from '../../lib/app-instance';
import { boardForDisplay, loadQuestBoard, readQuestFilters } from '../../lib/quest-board';

export const metadata: Metadata = {
  title: 'Quests · Tanduna',
  description: 'Open quests from public open-source roadmaps. Each one states its goal, acceptance criteria, proof and path fence.',
};

export default async function QuestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = readQuestFilters(await searchParams);
  const user = await currentActor();
  const app = await getApp();
  const [board, viewer] = await Promise.all([loadQuestBoard(app, filters), navigationViewer(user)]);
  return <QuestBoard viewer={viewer} board={boardForDisplay(board)} filters={filters} />;
}
