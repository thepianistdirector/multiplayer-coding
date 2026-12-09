'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { CampaignProject } from './CampaignProject';
import { SiteFrame, type Viewer } from './Frame';
import { ProjectFollow } from './ProjectFollow';
import { SubmitButton } from './SubmitButton';
import { isOpenTask, isPublicProject } from './labels';
import { authReturnEntry } from '../../lib/auth-return';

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
  // A task is offered as takeable only when its saved work status is open and it
  // is not an unpublished draft or submission; those stay maintainer-visible plans.
  const openTasks = campaign.tasks.filter(
    (task) =>
      isOpenTask(task.status) && task.publication?.state !== 'DRAFT' && task.publication?.state !== 'SUBMITTED',
  ).length;
  const tasksHref = `/p/${project.slug}/tasks`;
  // The plan action opens the frozen, separately approved roadmap, not the live task list.
  const roadmapHref = `/projects/${project.slug}/roadmap`;
  const actions = isMember ? (
    <>
      {openTasks > 0 ? (
        <Link href={tasksHref} className="td-btn td-btn-primary td-btn-lg">Take a quest</Link>
      ) : null}
      <Link href={workspaceHref} className={openTasks > 0 ? 'td-btn td-btn-lg' : 'td-btn td-btn-primary td-btn-lg'}>Open workspace</Link>
      <Link href={roadmapHref} className="td-btn td-btn-lg" prefetch={false}>Roadmap</Link>
    </>
  ) : viewer ? (
    <>
      <form action={join}>
        <input type="hidden" name="slug" value={project.slug} />
        <SubmitButton pendingLabel="Joining…">Join for free</SubmitButton>
      </form>
      <Link href={roadmapHref} className="td-btn td-btn-lg">Roadmap</Link>
    </>
  ) : (
    <>
      <Link href={authReturnEntry('/auth/sign-in', `/projects/${project.slug}`)} className="td-btn td-btn-primary td-btn-lg">Join for free</Link>
      <Link href={roadmapHref} className="td-btn td-btn-lg">Roadmap</Link>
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
