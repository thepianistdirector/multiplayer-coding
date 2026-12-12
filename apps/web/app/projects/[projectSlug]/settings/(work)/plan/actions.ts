'use server';

import { isDomainError } from '@multiplayer/domain';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { clearPublicReadCache } from '../../../../../../lib/public-read-cache';
import type { Problem, ReadResult, Receipt, Request, ReviewResult, SaveResult } from '../../../../../../lib/plan-editor';

async function editor(slug: string) {
  const actor = await currentActor();
  if (!actor) return null;
  const app = await getApp();
  const access = await app.getQuestPlanCapability(actor.id, slug);
  return access.canPreview ? { app, id: actor.id, canSave: access.canSave } : null;
}

function problem(error: unknown): Problem {
  if (isDomainError(error)) {
    if (error.code === 'CONFLICT') return { status: 'conflict' };
    if (error.code === 'INVALID_STATE') return { status: 'paused' };
    if (error.code === 'INVALID_INPUT') return { status: 'invalid', message: error.message };
    if (['FORBIDDEN', 'UNAUTHORIZED', 'NOT_FOUND', 'PRIVATE_PROJECT'].includes(error.code)) return { status: 'unavailable' };
  }
  return { status: 'unknown' };
}

const token = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const invalid = { status: 'invalid', message: 'Check the selected change and preview it again.' } as const;

// The browser submits the same serialized edit twice. The database validates fields, authority,
// protected work and the complete graph and binds the preview to this actor and version.
function parse(request: Request): Record<string, unknown> | null {
  if (!token(request?.version) || typeof request.edits !== 'string' || request.edits.length > 65536) return null;
  try {
    const edits = JSON.parse(request.edits);
    if (!edits || typeof edits !== 'object' || Array.isArray(edits)) return null;
    const keys = Object.keys(edits);
    if (!keys.length || keys.some(k => !['quests', 'waves', 'waveOrder'].includes(k) || !Array.isArray(edits[k]))) return null;
    if (edits.quests && (keys.length !== 1 || edits.quests.length !== 1)) return null;
    if (edits.waves && edits.waves.length !== 1) return null;
    return edits;
  } catch {
    return null;
  }
}

/** Use a stable snapshot for every page, even when the role or release switch changes. */
export async function readPlan(slug: string): Promise<ReadResult> {
  try {
    const who = await editor(slug);
    if (!who) return { status: 'unavailable' };
    const load = (offset = 0, expectedVersion?: string) =>
      who.app.getQuestPlan(who.id, slug, { offset, limit: 100, ...(expectedVersion ? { expectedVersion } : {}) });
    const first = await load();
    if (!('quests' in first)) return { status: 'conflict' };
    const { version, waves, totalQuests, writesEnabled } = first;
    const quests = [...first.quests];
    let offset = first.nextOffset;
    while (offset !== null) {
      if (!offset || offset !== quests.length || offset >= totalQuests) return { status: 'conflict' };
      const page = await load(offset, version);
      if (!('quests' in page) || page.version !== version || page.totalQuests !== totalQuests ||
          page.writesEnabled !== writesEnabled || page.quests.length === 0) return { status: 'conflict' };
      quests.push(...page.quests);
      offset = page.nextOffset;
    }
    if (quests.length !== totalQuests || new Set(quests.map(q => q.questId)).size !== totalQuests) return { status: 'conflict' };
    return { status: 'loaded', plan: { version, quests, waves, writesEnabled: who.canSave && writesEnabled } };
  } catch (error) {
    return problem(error);
  }
}

export async function previewPlan(slug: string, request: Request): Promise<ReviewResult> {
  try {
    const who = await editor(slug);
    if (!who) return { status: 'unavailable' };
    const edits = parse(request);
    if (!edits) return invalid;
    const preview = await who.app.getQuestPlan(who.id, slug, { expectedVersion: request.version, edits });
    if (!('digest' in preview) || !token(preview.digest) || preview.version !== request.version) return { status: 'conflict' };
    return { status: 'preview', preview, canSave: who.canSave };
  } catch (error) {
    return problem(error);
  }
}

export async function savePlan(slug: string, receipt: Receipt): Promise<SaveResult> {
  let committed = false;
  try {
    const who = await editor(slug);
    if (!who) return { status: 'unavailable' };
    if (!who.canSave) return { status: 'paused' };
    const edits = parse(receipt);
    if (!edits || !token(receipt.digest)) return invalid;
    const saved = await who.app.updateQuestPlan(who.id, slug, {
      expectedVersion: receipt.version, edits, previewDigest: receipt.digest,
    });
    committed = true;
    clearPublicReadCache();
    if (!saved.verified || !token(saved.version) || saved.version === receipt.version || saved.digest !== receipt.digest)
      return { status: 'unknown' };
    await saveApp(who.app);
    revalidatePath(`/projects/${slug}`);
    revalidatePath(`/projects/${slug}/settings/plan`);
    return { status: 'saved', version: saved.version };
  } catch (error) {
    return committed ? { status: 'unknown' } : problem(error);
  }
}
