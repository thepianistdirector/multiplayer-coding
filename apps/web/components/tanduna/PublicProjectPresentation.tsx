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
  const openTasks = campaign.tasks.filter((task) => task.status !== 'DONE' && task.status !== 'CANCELLED').length;
  const tasksHref = `/p/${project.slug}/tasks`;
  const actions = isMember ? (
    <>
      {openTasks > 0 ? (
        <Link href={tasksHref} className="td-btn td-btn-primary td-btn-lg">Take a task</Link>
      ) : null}
      <Link href={workspaceHref} className={openTasks > 0 ? 'td-btn td-btn-lg' : 'td-btn td-btn-primary td-btn-lg'}>Open workspace</Link>
    </>
  ) : viewer ? (
    <>
      <form action={join}>
        <input type="hidden" name="slug" value={project.slug} />
        <SubmitButton pendingLabel="Joining…">Join for free</SubmitButton>
      </form>
      <Link href={tasksHref} className="td-btn td-btn-lg">Read the plan</Link>
    </>
  ) : (
    <>
      <Link href="/auth/sign-in" className="td-btn td-btn-primary td-btn-lg">Join for free</Link>
      <Link href={tasksHref} className="td-btn td-btn-lg">Read the plan</Link>
    </>
  );
  const isPublic = isPublicProject(project);
  return <SiteFrame viewer={viewer}>
    <CampaignProject {...campaign} actions={<>
      {actions}
      {isPublic && viewer ? (
        <ProjectFollow key={project.id} action={follow} slug={project.slug} following={following} />
      ) : null}
    </>} />
  </SiteFrame>;
}
