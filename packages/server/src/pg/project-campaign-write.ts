import { DomainError } from '@multiplayer/domain';
import { parseUpdateProjectCampaignContentInput, type UpdateProjectCampaignContentInput } from '../project-campaign-write.js';
import { resolveProjectCampaignContent } from '../project-campaign.js';
import type { ProjectCampaignContentView } from '../query-types.js';
import { loadVisibleProjectBySlug, mapProject, requireCapPg } from './authz.js';
import { withActor, type PgContext } from './client.js';

export async function updateProjectCampaignContent(ctx: PgContext, actorId: string, slug: string, input: UpdateProjectCampaignContentInput): Promise<ProjectCampaignContentView> {
  const { expected, content } = parseUpdateProjectCampaignContentInput(input);
  const row = await withActor(ctx.pool, actorId, async tx => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    await requireCapPg(tx, actorId, project.id, 'project.configure');
    if (project.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', 'Campaign authoring requires a public project');
    try {
      const result = await tx.query('SELECT * FROM public.update_project_campaign_content_guarded($1, $2::jsonb, $3::jsonb)', [project.id, JSON.stringify(expected), JSON.stringify(content)]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Project not found');
      return result.rows[0] as Record<string, unknown>;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'Campaign content changed. Reload it before saving.');
      if (code === '22023' || code === '22001' || code === '22021') throw new DomainError('INVALID_INPUT', 'Invalid campaign content');
      throw error;
    }
  });
  // The returned row is the committed content; optional cover resolution does not hold the write lock.
  return resolveProjectCampaignContent(mapProject(row), { coverAltText: row.cover_alt_text, links: row.campaign_links, storySections: row.campaign_story_sections }, ctx.adapters.storage);
}
