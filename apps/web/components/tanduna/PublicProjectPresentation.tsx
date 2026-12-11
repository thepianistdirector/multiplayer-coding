'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { CampaignProject } from './CampaignProject';
import { SiteFrame, type Viewer } from './Frame';
import { ProjectBar } from './ProjectNav';
import { isOpenTask } from './labels';
import { SubmitButton } from './SubmitButton';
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
  const quests = `/projects/${project.slug}/quests`;
  const ready = Boolean(campaign.availableTaskIds?.length);
  const publish = isMember && canManage && !campaign.tasks.some((task) =>
    isOpenTask(task.status) &&
    (task.publication?.state === 'PUBLISHED' || task.publication?.state === 'LEGACY_UNREVIEWED'),
  );
  const actions = (
    <>
      {publish ? (
        <Link href={`${quests}/new`} className="td-btn td-btn-primary td-btn-lg">Publish a quest</Link>
      ) : (
        <Link href={ready ? `${quests}?available=1` : quests} className="td-btn td-btn-primary td-btn-lg">
          {isMember && ready ? 'Take a quest' : 'Browse quests'}
        </Link>
      )}
      {isMember ? null : viewer ? (
        <form action={join}>
          <input type="hidden" name="slug" value={project.slug} />
          <SubmitButton pendingLabel="Joining…" className="td-btn td-btn-lg">Join for free</SubmitButton>
        </form>
      ) : (
        <Link href={authReturnEntry('/auth/sign-in', `/projects/${project.slug}`)} className="td-btn td-btn-lg">Join for free</Link>
      )}
    </>
  );
  return (
    <SiteFrame viewer={viewer} subnav={<ProjectBar project={project} canManage={canManage} />}>
      <CampaignProject {...campaign} actions={actions} />
    </SiteFrame>
  );
}
