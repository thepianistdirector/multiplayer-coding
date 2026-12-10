'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { CampaignProject } from './CampaignProject';
import { SiteFrame, type Viewer } from './Frame';
import { ProjectBar } from './ProjectNav';
import { SubmitButton } from './SubmitButton';
import { isOpenTask } from './labels';
import { authReturnEntry } from '../../lib/auth-return';

/** All visible elements resolve together from saved data; server actions remain server references. */
export function PublicProjectPresentation({ campaign, viewer, isMember, canManage = false, join }: {
  campaign: Omit<ComponentProps<typeof CampaignProject>, 'actions'>;
  viewer: Viewer;
  isMember: boolean;
  /** Shows the Settings tab, and how to publish a quest when none is open. */
  canManage?: boolean;
  join: (formData: FormData) => Promise<void>;
}) {
  const project = campaign.project;
  // A task is offered as takeable only when its saved work status is open and it
  // is not an unpublished draft or submission; those stay maintainer-visible plans.
  const openTasks = campaign.tasks.filter(
    (task) =>
      isOpenTask(task.status) && task.publication?.state !== 'DRAFT' && task.publication?.state !== 'SUBMITTED',
  ).length;
  // Where to go next is in the tabs; the page itself offers the one thing to do.
  const actions = isMember ? (
    openTasks > 0 ? (
      <Link href={`/projects/${project.slug}/quests`} className="td-btn td-btn-primary td-btn-lg">Take a quest</Link>
    ) : canManage ? (
      <Link href={`/projects/${project.slug}/quests/new`} className="td-btn td-btn-primary td-btn-lg">Publish a quest</Link>
    ) : null
  ) : viewer ? (
    <form action={join}>
      <input type="hidden" name="slug" value={project.slug} />
      <SubmitButton pendingLabel="Joining…">Join for free</SubmitButton>
    </form>
  ) : (
    <Link href={authReturnEntry('/auth/sign-in', `/projects/${project.slug}`)} className="td-btn td-btn-primary td-btn-lg">Join for free</Link>
  );
  return <SiteFrame viewer={viewer} subnav={<ProjectBar project={project} canManage={canManage} />}>
    <CampaignProject {...campaign} actions={actions} />
  </SiteFrame>;
}
