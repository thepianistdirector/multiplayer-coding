import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteFrame } from '../../../../../components/tanduna/Frame';
import { Icon } from '../../../../../components/tanduna/Icon';
import { ContentTitle } from '../../../../../components/tanduna/LocationBar';
import { ProjectCreateForm } from '../../../../../components/tanduna/ProjectCreateForm';
import { requireActor } from '../../../../../lib/actor';
import { publicRepositoryCandidate } from '../../../../../lib/github-connection-handlers';
import { buildGitHubAppInstallUrl } from '../../../../../lib/github-project-connection';
import { loadOrgWorkspace } from '../../../../../lib/load-org';
import { loadOrNotFound } from '../../../../../lib/not-found';
import {
  isOrganizationMember,
  organizationProjectsPath,
  projectDraftKey,
} from '../../../../../lib/organization-project-form';
import { createOrganizationProjectAction } from './actions';

/**
 * New project inside one organization. Only a signed-in actual member of the
 * organization, in any role, gets the form; anyone else gets the same not-found
 * answer the organization routes give for what they may not see. The organization
 * is bound to the action from this route: the form carries no selector and no
 * editable association, and the action reads the actor, the organization and the
 * membership again on every submission.
 */
export default async function OrgNewProject({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ github?: string }>;
}) {
  const { orgSlug } = await params;
  const user = await requireActor();
  const { app, org, members } = await loadOrgWorkspace(orgSlug);
  if (!isOrganizationMember(members, user.id)) notFound();
  const [candidates, identity, query] = await Promise.all([
    loadOrNotFound(() => app.listGitHubRepositoryCandidates(user.id, null)),
    loadOrNotFound(() => app.getSourceControlIdentity(user.id)),
    searchParams,
  ]);
  const appSlug = process.env.GITHUB_APP_SLUG?.trim();
  const viewer = { displayName: user.displayName, username: user.username };
  const projectsHref = organizationProjectsPath(org.slug);
  const action = createOrganizationProjectAction.bind(null, org.slug);

  return (
    <SiteFrame viewer={viewer} footer={false}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          {/* A long organization name wraps onto further lines instead of overflowing or being cut. */}
          <ol className="td-crumbs -ml-1.5 flex-wrap">
            <li className="min-w-0 max-w-full">
              <Link
                href={`/o/${org.slug}`}
                title={org.name}
                className="!overflow-visible !whitespace-normal !leading-[1.4] py-1 [overflow-wrap:anywhere]"
              >
                {org.name}
              </Link>
            </li>
            <li className="!flex-none">
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <Link href={projectsHref}>Projects</Link>
            </li>
            <li className="!flex-none">
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span className="td-crumb-current" aria-current="page">
                New
              </span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle title="New" sub={<span className="[overflow-wrap:anywhere]">{org.name}</span>} />
        </div>

        <div className="td-content-narrow">
          <ProjectCreateForm
            action={action}
            actorId={user.id}
            organization={{ id: org.id, slug: org.slug }}
            cancelHref={projectsHref}
            draftKey={projectDraftKey(user.id, org.id)}
            repositorySetup={{
              candidates: candidates.map(publicRepositoryCandidate),
              identityLogin: identity?.login ?? null,
              installationUrl: appSlug ? buildGitHubAppInstallUrl(appSlug) : null,
              returnStatus: query.github ?? null,
            }}
          />
        </div>
      </main>
    </SiteFrame>
  );
}
