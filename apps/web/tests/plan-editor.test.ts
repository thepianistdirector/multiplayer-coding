import { describe, expect, it } from 'vitest';
import { matchesPreview, questEdits, waveEdits, waveLocked, linkWarnings, canMoveWave, canRemoveWave } from '../lib/plan-editor';

const wave = { id: 'w1', key: 'wave:a', name: 'Survey', position: 1, publicationId: 'p1', startsOn: '2026-02-01', endsOn: null };
const now = { ...wave, id: 'w2', key: 'wave:b', name: 'Map', position: 2, publicationId: 'p2' };
const later = { ...wave, id: 'w3', key: 'wave:c', name: 'Send', position: 3, publicationId: 'p3' };
const quest = { questId: 'a', title: 'Map the trail', revision: 3, waveKey: wave.key, status: 'READY', dependsOnQuestIds: ['old', 'missing', 'done'], editable: true, current: true, available: false, publicationId: 'p1', roadmapPosition: 3 };
const held = { ...quest, questId: 'b', publicationId: 'p2', status: 'CLAIMED', editable: false, waveKey: now.key, dependsOnQuestIds: [] };
const old = { ...held, questId: 'old', current: false, status: 'CANCELLED', waveKey: null };
const done = { ...old, questId: 'done', current: true, status: 'DONE' };
const plan = { version: '1'.repeat(64), writesEnabled: true, quests: [quest, held, old, done], waves: [wave, now, later] };

describe('editing a saved wave or quest', () => {
  it('moves a quest without dropping its inherited closed, missing or finished prerequisites', () => {
    expect(linkWarnings(quest, new Map(plan.quests.map(q => [q.questId, q])))).toEqual(['old', 'missing']);
    expect(questEdits(quest, now.key, [...quest.dependsOnQuestIds])).toEqual({ quests: [{ questId: 'a', waveKey: now.key }] });
    expect(questEdits(quest, wave.key, [...quest.dependsOnQuestIds, 'b'])).toEqual({
      quests: [{ questId: 'a', dependsOnQuestIds: ['old', 'missing', 'done', 'b'] }],
    });
    expect(questEdits(quest, wave.key, [])).toEqual({ quests: [{ questId: 'a', dependsOnQuestIds: [] }] });
    expect(questEdits(quest, wave.key, quest.dependsOnQuestIds)).toBeNull();
  });

  it('preserves occupied wave positions, including when removing an earlier empty wave', () => {
    const locked = waveLocked(plan);
    expect(locked.has(now.key)).toBe(true);
    expect(canRemoveWave({ ...plan, quests: [held] }, wave.key)).toBe(false);
    expect(canRemoveWave(plan, later.key)).toBe(true);
    expect(canRemoveWave(plan, wave.key)).toBe(false);
    expect(canMoveWave(plan.waves, locked, wave.key, 3)).toBe(false);
    expect(canMoveWave(plan.waves, locked, later.key, 1)).toBe(false);
    expect(canMoveWave(plan.waves, new Set(), now.key, 3)).toBe(true);
    expect(waveEdits(plan.waves, { ...wave, startsOn: null, position: 3 })).toEqual({
      waves: [{ key: wave.key, action: 'edit', startsOn: null }], waveOrder: [now.key, later.key, wave.key],
    });
    expect(waveEdits(plan.waves, wave)).toBeNull();
    expect(waveEdits(plan.waves, { ...wave, key: 'new:map', name: 'Test', position: 4 })).toEqual({
      waves: [{ action: 'add', key: 'new:map', name: 'Test', startsOn: wave.startsOn, endsOn: null }],
    });
  });

  it('requires a newer read with every expected result after an uncertain response', () => {
    const next = { ...quest, dependsOnQuestIds: ['b'] };
    const preview = { version: plan.version, digest: 'c'.repeat(64), changes: {
      waves: { [later.key]: { before: later, after: null } }, quests: { a: { before: quest, after: next } },
    } };
    const changed = { ...plan, version: '2'.repeat(64), waves: [wave, now], quests: [held, next, old, done] };
    expect(matchesPreview(changed, preview)).toBe(true);
    expect(matchesPreview({ ...changed, version: plan.version }, preview)).toBe(false);
    expect(matchesPreview({ ...changed, waves: plan.waves }, preview)).toBe(false);
    expect(matchesPreview({ ...changed, quests: plan.quests }, preview)).toBe(false);
    expect(matchesPreview({ ...changed, quests: [{ ...next, revision: 4 }] }, preview)).toBe(false);
  });
});
