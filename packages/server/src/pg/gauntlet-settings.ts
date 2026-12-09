import type { PoolClient } from './client.js';
import { DomainError, normalizeGauntletSettings, type GauntletSettings } from '@multiplayer/domain';

export function settingsFrom(value: unknown): GauntletSettings | null {
  if (value === null || value === undefined) return null;
  const settings = normalizeGauntletSettings(value);
  if (!settings) throw new DomainError('INVALID_STATE', 'Invalid stored Gauntlet settings');
  return settings;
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
