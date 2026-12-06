import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { parseExpectedProjectCampaignContentSnapshot, parseProjectCampaignContentSnapshot, type ProjectCampaignContentSnapshot, type UpdateProjectCampaignContentInput } from '../src/project-campaign-write.js';
import type { ProjectCampaignContentView } from '../src/query-types.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const saved = (view: ProjectCampaignContentView): ProjectCampaignContentSnapshot => ({ descriptionMarkdown: view.project.descriptionMarkdown, storySections: view.storySections, links: view.links });
const content: ProjectCampaignContentSnapshot = { descriptionMarkdown: '  Campaign introduction\n\nKeep this spacing.  ', storySections: [{ heading: ' Why this exists ', bodyMarkdown: 'Line one\r\n\r\nLine two 🦊' }, { heading: 'Progress', bodyMarkdown: '- Saved result\n- Next step' }], links: [{ label: ' Project site ', url: 'https://example.test/path?from=campaign#story' }, { label: 'Reference', url: 'http://example.test/reference' }] };

describe('ordinary public campaign content authoring', () => {
  let app: TestApp;
  let projectId: string;
  let initial: ProjectCampaignContentView;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'editor', 'member']) await app.createSeedUser({ id, email: `${id}@campaign-write.test`, username: `campaign_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Campaign authoring fixture', slug: 'campaign-authoring', tagline: 'Existing tagline', descriptionMarkdown: 'Legacy description', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT' });
    projectId = project.id; initial = await app.getProjectCampaignContent('campaign-authoring', 'owner');
  });
  it('saves, reloads, reorders and clears only campaign content with exact meaningful text', async () => {
    expect(saved(initial)).toEqual({ descriptionMarkdown: 'Legacy description', storySections: null, links: null });
    if (app instanceof MultiplayerApp) app.db.projectCampaignContents.push({ projectId, coverAltText: 'Existing cover description', storySections: null, links: null });
    else await ownerTestPool()!.query('UPDATE projects SET cover_alt_text=$2 WHERE id=$1', [projectId, 'Existing cover description']);
    const view = await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content });
    if (app instanceof MultiplayerApp) expect(app.db.projectCampaignContents.find(row => row.projectId === projectId)?.coverAltText).toBe('Existing cover description');
    else expect((await ownerTestPool()!.query('SELECT cover_alt_text FROM projects WHERE id=$1', [projectId])).rows[0].cover_alt_text).toBe('Existing cover description');
    expect(saved(view)).toEqual(content); expect(view.project).toEqual({ ...initial.project, descriptionMarkdown: content.descriptionMarkdown }); expect(view.cover).toEqual(initial.cover);
    expect(saved(await app.getProjectCampaignContent('campaign-authoring', null))).toEqual(content);
    if (app instanceof MultiplayerApp) {
      const directory = await mkdtemp(path.join(tmpdir(), 'campaign-write-'));
      try { const file = path.join(directory, 'app.json'); await persistDatabase(app.db, file); const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters); expect(saved(await reloaded.getProjectCampaignContent('campaign-authoring', null))).toEqual(content); } finally { await rm(directory, { recursive: true, force: true }); }
    }
    const reordered = { ...content, storySections: [...content.storySections!].reverse(), links: [...content.links!].reverse() };
    expect(saved(await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: content, content: reordered }))).toEqual(reordered);
    const cleared = { descriptionMarkdown: '', storySections: [], links: [] };
    expect(saved(await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: reordered, content: cleared }))).toEqual(cleared);
    const legacyNulls = { descriptionMarkdown: '', storySections: null, links: null };
    expect(saved(await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: cleared, content: legacyNulls }))).toEqual(legacyNulls);
  });
  it('rejects stale complete snapshots and allows exactly one concurrent save', async () => {
    const results = await Promise.allSettled([
      app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content }),
      app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content: { ...content, descriptionMarkdown: 'Other editor' } }),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
    const current = await app.getProjectCampaignContent('campaign-authoring', null);
    await expect(app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content: { ...content, descriptionMarkdown: 'Stale overwrite' } })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await app.getProjectCampaignContent('campaign-authoring', null)).toEqual(current);
    await expect(app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: { ...saved(current), links: [...saved(current).links!].reverse() }, content })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('rejects invalid later fields without partial changes or unsupported project field writes', async () => {
    const invalid: unknown[] = [
      { ...content, links: [{ label: 'Not saved', url: 'javascript:alert(1)' }] },
      { ...content, storySections: [{ heading: ' ', bodyMarkdown: 'Something' }] },
      { ...content, descriptionMarkdown: 'Changed\0description' },
      { ...content, descriptionMarkdown: '\ud800' },
      { ...content, status: 'ARCHIVED' },
      { ...content, links: Array.from({ length: 21 }, () => ({ label: 'Site', url: 'https://example.test' })) },
    ];
    for (const next of invalid) {
      await expect(app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content: next } as UpdateProjectCampaignContentInput)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(await app.getProjectCampaignContent('campaign-authoring', null)).toEqual(initial);
    }
  });
  it('uses the existing configure capability for an authorized editor and ordinary denied member', async () => {
    // Explicit local membership fixtures; no role mutation protocol is exercised by this authoring test.
    if (app instanceof MultiplayerApp) {
      app.db.projectMembers.push({ projectId, userId: 'editor', role: 'ADMIN', sponsored: false, createdAt: 1 });
      app.db.projectMembers.push({ projectId, userId: 'member', role: 'MAINTAINER', sponsored: false, createdAt: 1 });
    } else {
      await ownerTestPool()!.query("INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,'editor','ADMIN',false,1),($1,'member','MAINTAINER',false,1)", [projectId]);
    }
    await expect(app.updateProjectCampaignContent('member', 'campaign-authoring', { expected: saved(initial), content })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await app.getProjectCampaignContent('campaign-authoring', null)).toEqual(initial);
    expect(saved(await app.updateProjectCampaignContent('editor', 'campaign-authoring', { expected: saved(initial), content }))).toEqual(content);
  });
  it('allows clearing legacy content beyond new authoring limits without changing other project facts', async () => {
    const oldDescription = 'x'.repeat(100001);
    if (app instanceof MultiplayerApp) app.db.projects.find(project => project.id === projectId)!.descriptionMarkdown = oldDescription;
    else await ownerTestPool()!.query('UPDATE projects SET description_markdown=$2 WHERE id=$1', [projectId, oldDescription]);
    const legacy = await app.getProjectCampaignContent('campaign-authoring', 'owner');
    expect(parseExpectedProjectCampaignContentSnapshot(saved(legacy)).descriptionMarkdown).toBe(oldDescription);
    const view = await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(legacy), content: { descriptionMarkdown: '', storySections: null, links: null } });
    expect(view.project).toEqual({ ...legacy.project, descriptionMarkdown: '' });
  });
  it('counts Unicode codepoints and aggregate UTF8 bytes without normalizing content', async () => {
    const unicode = { descriptionMarkdown: '🦊'.repeat(75000), storySections: null, links: null };
    expect(parseProjectCampaignContentSnapshot(unicode)).toEqual(unicode);
    expect(saved(await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content: unicode }))).toEqual(unicode);
    expect(() => parseProjectCampaignContentSnapshot({ ...unicode, descriptionMarkdown: '🦊'.repeat(75001) })).toThrow('300000 UTF-8 bytes');
    expect(() => parseProjectCampaignContentSnapshot({ ...content, descriptionMarkdown: 'x'.repeat(100001) })).toThrow('100000 characters');
    expect(() => parseProjectCampaignContentSnapshot({ descriptionMarkdown: 'x'.repeat(100000), storySections: Array.from({ length: 11 }, () => ({ heading: 'Section', bodyMarkdown: 'x'.repeat(20000) })), links: null })).toThrow('300000 UTF-8 bytes');
    expect(parseProjectCampaignContentSnapshot(content)).toEqual(content);
  });
  it.skipIf(process.env.TEST_PG === '1')('rechecks the file snapshot after delayed cover resolution without overwriting the newer save', async () => {
    if (!(app instanceof MultiplayerApp)) throw new Error('File fixture required');
    app.db.projects.find(project => project.id === projectId)!.coverObjectKey = 'fixture-cover';
    let release!: () => void; let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const reached = new Promise<void>(resolve => { started = resolve; });
    let calls = 0;
    app.adapters.storage.get = async () => { if (calls++ === 0) { started(); await gate; } return null; };
    const first = app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content });
    await reached;
    const newer = { ...content, descriptionMarkdown: 'Confirmed while first view awaited cover' };
    await app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content: newer });
    release();
    await expect(first).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(saved(await app.getProjectCampaignContent('campaign-authoring', null))).toEqual(newer);
  });
  it.skipIf(process.env.TEST_PG !== '1')('rolls back all campaign columns when the guarded database mutation fails', async () => {
    const pool = ownerTestPool()!;
    await pool.query(`CREATE FUNCTION public.campaign_write_fixture_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Ordinary campaign rollback fixture'; END $$`);
    await pool.query(`CREATE TRIGGER campaign_write_fixture_failure AFTER UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.campaign_write_fixture_failure()`);
    try {
      await expect(app.updateProjectCampaignContent('owner', 'campaign-authoring', { expected: saved(initial), content })).rejects.toThrow('Ordinary campaign rollback fixture');
      expect(await app.getProjectCampaignContent('campaign-authoring', null)).toEqual(initial);
    } finally {
      await pool.query('DROP TRIGGER campaign_write_fixture_failure ON public.projects');
      await pool.query('DROP FUNCTION public.campaign_write_fixture_failure()');
    }
  });

});
