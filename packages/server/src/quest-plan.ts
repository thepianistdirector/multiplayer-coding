export type QuestPlanCapability = { canPreview: boolean; canSave: boolean };
export type QuestPlanWave = {
  key: string;
  id: string;
  publicationId: string | null;
  name: string;
  position: number;
  startsOn: string | null;
  endsOn: string | null;
};
export type QuestPlanItem = {
  questId: string;
  title: string;
  status: string;
  revision: number;
  publicationId: string | null;
  roadmapPosition: number | null;
  waveKey: string | null;
  dependsOnQuestIds: string[];
  current: boolean;
  editable: boolean;
  available: boolean;
};
export type QuestPlanSnapshot = {
  version: string;
  writesEnabled: boolean;
  quests: Record<string, QuestPlanItem>;
  waves: Record<string, QuestPlanWave>;
};
type Changes<T> = Record<string, { before: T | null; after: T | null }>;
export type QuestPlanPreview = {
  version: string;
  digest: string;
  changes: { waves: Changes<QuestPlanWave>; quests: Changes<QuestPlanItem> };
};
export type QuestPlanPage = {
  version: string;
  writesEnabled: boolean;
  waves: QuestPlanWave[];
  quests: QuestPlanItem[];
  totalQuests: number;
  nextOffset: number | null;
};
export type QuestPlanInput = { expectedVersion: string; edits: Record<string, unknown> };
export type QuestPlanRead = QuestPlanInput | { expectedVersion?: string; offset?: number; limit?: number };
export type QuestPlanSave = QuestPlanInput & { previewDigest: string };
export type SavedQuestPlan = QuestPlanPreview & { verified: true };
