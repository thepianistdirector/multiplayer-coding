import { assertCapability, canonicalize, capabilitiesForOrgRole, capabilitiesForProjectRole, DomainError, unionCapabilities } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { resolveProjectCampaignContent } from './project-campaign.js';
import { parseUpdateProjectCampaignContentInput, type ProjectCampaignContentSnapshot, type UpdateProjectCampaignContentInput } from './project-campaign-write.js';
import type { Project } from './models.js';
import type { ProjectCampaignContentView } from './query-types.js';

function storedContent(app: MultiplayerApp, project: Project): ProjectCampaignContentSnapshot {
  const metadata = app.db.projectCampaignContents.find(row => row.projectId === project.id);
  return { descriptionMarkdown: project.descriptionMarkdown, storySections: metadata?.storySections ?? null, links: metadata?.links ?? null };
}
function requireCurrentEditor(app: MultiplayerApp, actorId: string, project: Project): void {
  if (project.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', 'Campaign authoring requires a public project');
  const member = app.db.projectMembers.find(row => row.projectId === project.id && row.userId === actorId);
  const org = project.organizationId ? app.db.organizationMembers.find(row => row.organizationId === project.organizationId && row.userId === actorId) : null;
  assertCapability(unionCapabilities(member ? capabilitiesForProjectRole(member.role) : new Set(), org ? capabilitiesForOrgRole(org.role) : new Set()), 'project.configure');
}

export async function updateProjectCampaignContent(app: MultiplayerApp, actorId: string, projectSlug: string, input: UpdateProjectCampaignContentInput): Promise<ProjectCampaignContentView> {
  const { expected, content } = parseUpdateProjectCampaignContentInput(input);
  const project = await app.getProjectBySlug(projectSlug, actorId);
  await app.requireCap(actorId, project, 'project.configure');
  requireCurrentEditor(app, actorId, project);
  const metadata = app.db.projectCampaignContents.find(row => row.projectId === project.id);
  // Resolve the existing optional cover before committing memory. No partial content on awaited failure.
  const view = await resolveProjectCampaignContent({ ...project, descriptionMarkdown: content.descriptionMarkdown }, { coverAltText: metadata?.coverAltText ?? null, links: content.links, storySections: content.storySections }, app.adapters.storage);
  const current = app.db.projects.find(row => row.id === project.id);
  if (!current || current.slug !== projectSlug) throw new DomainError('NOT_FOUND', 'Project not found');
  // All post-await checks and the three-field mutation are synchronous in the file fixture.
  requireCurrentEditor(app, actorId, current);
  if (canonicalize(storedContent(app, current)) !== canonicalize(expected)) throw new DomainError('CONFLICT', 'Campaign content changed. Reload it before saving.');
  const currentMetadata = app.db.projectCampaignContents.find(row => row.projectId === current.id);
  current.descriptionMarkdown = content.descriptionMarkdown;
  if (currentMetadata) { currentMetadata.storySections = content.storySections; currentMetadata.links = content.links; }
  else app.db.projectCampaignContents.push({ projectId: current.id, coverAltText: null, storySections: content.storySections, links: content.links });
  return { ...view, project: { ...current }, storySections: structuredClone(content.storySections), links: structuredClone(content.links) };
}
