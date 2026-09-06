'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { CampaignProject } from './CampaignProject';
import { SiteFrame, type Viewer } from './Frame';
import { ProjectFollow } from './ProjectFollow';
import { SubmitButton } from './SubmitButton';
import { isPublicProject } from './labels';

/** All visible elements resolve together from saved data; server actions remain server references. */
export function PublicProjectPresentation({ campaign, viewer, isMember, following, join, follow }: {
  campaign: Omit<ComponentProps<typeof CampaignProject>, 'actions'>;
  viewer: Viewer;
  isMember: boolean;
  following: boolean;
  join: (formData: FormData) => Promise<void>;
  follow: ComponentProps<typeof ProjectFollow>['action'];
}) {
  const project = campaign.project;
  const workspaceHref = `/p/${project.slug}`;
  const actions = isMember ? (
    <Link href={workspaceHref} className="td-btn td-btn-primary td-btn-lg">Open workspace</Link>
  ) : viewer ? (
    <>
      <Link href={workspaceHref} className="td-btn td-btn-ghost td-btn-lg">Open workspace</Link>
      <form action={join}>
        <input type="hidden" name="slug" value={project.slug} />
        <SubmitButton pendingLabel="Joining…">Join for free</SubmitButton>
      </form>
    </>
  ) : (
    <>
      <Link href={workspaceHref} className="td-btn td-btn-ghost td-btn-lg">Open workspace</Link>
      <Link href="/auth/sign-in" className="td-btn td-btn-primary td-btn-lg">Sign in to join</Link>
    </>
  );
  const isPublic = isPublicProject(project);
  return <SiteFrame viewer={viewer}>
    <CampaignProject {...campaign} actions={<>
      {actions}
      <Link className="td-btn td-btn-sm" href={`/projects/${project.slug}/roadmap`}>Published task plans</Link>
      {isPublic && viewer ? (
        <ProjectFollow key={project.id} action={follow} slug={project.slug} following={following} />
      ) : isPublic ? (
        <Link href="/auth/sign-in" className="td-btn td-btn-ghost td-btn-lg">Sign in to follow</Link>
      ) : null}
    </>} />
  </SiteFrame>;
}
