import { canonicalize } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';

type Read = Awaited<ReturnType<AppContract['getQuestPlan']>>;
export type Preview = Extract<Read, { digest: string }>;
export type Plan = Omit<Exclude<Read, Preview>, 'nextOffset' | 'totalQuests'>;
export type Quest = Plan['quests'][number];
export type Wave = Plan['waves'][number];
export type Request = { version: string; edits: string };
export type Receipt = Request & { digest: string };
export type Problem = { status: 'unavailable' | 'paused' | 'conflict' | 'unknown' } | { status: 'invalid'; message: string };
export type ReviewResult = Problem | { status: 'preview'; preview: Preview; canSave: boolean };
export type ReadResult = Problem | { status: 'loaded'; plan: Plan };
export type SaveResult = Problem | { status: 'saved'; version: string };

export const isOpenQuest = (q: Quest) => q.current && q.status !== 'DONE' && q.status !== 'CANCELLED';

type WaveMembers = { total: number; open: number };

/** Count by stable key. A name can occur in multiple publications. */
export function waveMembers(quests: Quest[]) {
  const counts = new Map<string, WaveMembers>();
  for (const q of quests) {
    if (!q.waveKey) continue;
    const count = counts.get(q.waveKey) ?? { total: 0, open: 0 };
    count.total++;
    if (isOpenQuest(q)) count.open++;
    counts.set(q.waveKey, count);
  }
  return counts;
}

export function waveContents(count?: WaveMembers) {
  if (!count?.total) return 'Empty';
  return count.open ? `${count.open} open` : 'History only';
}

export function duplicateTitles(quests: Quest[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const q of quests) {
    if (seen.has(q.title)) repeated.add(q.title);
    seen.add(q.title);
  }
  return repeated;
}

export function linkWarnings(quest: Quest, quests: ReadonlyMap<string, Quest>): string[] {
  return quest.dependsOnQuestIds.filter(id => {
    const link = quests.get(id);
    return !link?.current || link.status === 'CANCELLED';
  });
}

/** Omission preserves inherited prerequisites, including older links no longer offered in the picker. */
export function questEdits(quest: Quest, waveKey: string | null, links: string[]) {
  const changed = canonicalize(links) !== canonicalize(quest.dependsOnQuestIds);
  if (!changed && waveKey === quest.waveKey) return null;
  return { quests: [{
    questId: quest.questId,
    ...(waveKey !== quest.waveKey ? { waveKey } : {}),
    ...(changed ? { dependsOnQuestIds: links } : {}),
  }] };
}

export function waveLocked(plan: Plan) {
  return new Set(plan.quests.flatMap(q => !q.editable && q.waveKey ? [q.waveKey] : []));
}

/** Moving over a fixed wave would shift its absolute position. */
export function canMoveWave(waves: Wave[], locked: Set<string>, key: string, position: number) {
  const from = waves.findIndex(w => w.key === key);
  const to = position - 1;
  return from >= 0 && to >= 0 && to < waves.length &&
    waves.slice(Math.min(from, to), Math.max(from, to) + 1).every(w => !locked.has(w.key));
}

export function canRemoveWave(plan: Plan, key: string) {
  if (plan.quests.some(q => q.waveKey === key)) return false;
  return canMoveWave(plan.waves, waveLocked(plan), key, plan.waves.length);
}

export function waveEdits(waves: Wave[], next: Pick<Wave, 'key' | 'name' | 'position' | 'startsOn' | 'endsOn'>) {
  const { key, name, startsOn, endsOn, position } = next;
  const current = waves.find(w => w.key === key);
  if (!current) return { waves: [{ action: 'add', key, name, startsOn, endsOn }] };
  const fields = {
    ...(name === current.name ? {} : { name }),
    ...(startsOn === current.startsOn ? {} : { startsOn }),
    ...(endsOn === current.endsOn ? {} : { endsOn }),
  };
  const order = waves.map(w => w.key).filter(k => k !== key);
  order.splice(position - 1, 0, key);
  const changed = Object.keys(fields).length > 0;
  if (!changed && position === current.position) return null;
  return {
    ...(changed ? { waves: [{ action: 'edit', key, ...fields }] } : {}),
    ...(position !== current.position ? { waveOrder: order } : {}),
  };
}

/** An advanced version by itself cannot confirm an uncertain save. Compare every affected object. */
export function matchesPreview(plan: Plan, preview: Preview): boolean {
  if (plan.version === preview.version) return false;
  const quests = new Map(plan.quests.map(quest => [quest.questId, quest]));
  const waves = new Map(plan.waves.map(wave => [wave.key, wave]));
  return Object.entries(preview.changes.quests).every(([id, change]) => canonicalize(quests.get(id) ?? null) === canonicalize(change.after))
    && Object.entries(preview.changes.waves).every(([id, change]) => canonicalize(waves.get(id) ?? null) === canonicalize(change.after));
}
