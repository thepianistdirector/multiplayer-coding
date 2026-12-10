import type { PoolClient } from './client.js';
import { DomainError, normalizeGauntletSettings, type GauntletSettings } from '@multiplayer/domain';
import { now } from '../ids.js';

export function settingsFrom(value: unknown): GauntletSettings | null {
  if (value === null || value === undefined) return null;
  const settings = normalizeGauntletSettings(value);
  if (!settings) throw new DomainError('INVALID_STATE', 'Invalid stored Gauntlet settings');
  return settings;
}

/** Writes a quest's settings inside the caller's transaction, which has already checked task.create. */
export async function saveQuestGauntletSettings(tx: PoolClient, projectId: string, taskId: string, actorId: string, settings: GauntletSettings): Promise<void> {
  await tx.query(
    `INSERT INTO quest_gauntlet_settings (task_id, project_id, size_class, max_changed_lines, budget_reason, updated_by, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (task_id) DO UPDATE SET size_class = EXCLUDED.size_class, max_changed_lines = EXCLUDED.max_changed_lines,
       budget_reason = EXCLUDED.budget_reason, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
    [taskId, projectId, settings.sizeClass, settings.maxChangedLines, settings.budgetReason, actorId, now()],
  );
}

/** The quest's stored Gauntlet settings as the viewer's transaction can read them; null uses the class default. */
export async function questGauntletSettingsFor(tx: PoolClient, taskId: string): Promise<GauntletSettings | null> {
  const stored = (
    await tx.query<{ size_class: string; max_changed_lines: number | null; budget_reason: string | null }>(
      'SELECT size_class, max_changed_lines, budget_reason FROM quest_gauntlet_settings WHERE task_id = $1',
      [taskId],
    )
  ).rows[0];
  return stored ? settingsFrom({ sizeClass: stored.size_class, maxChangedLines: stored.max_changed_lines, budgetReason: stored.budget_reason }) : null;
}
