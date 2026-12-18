import Link from 'next/link';
import { PROFILE_DETAILS_LIMITS } from '@multiplayer/server';
import { AppFrame } from '../../../components/tanduna/Frame';
import { GitHubAccountLink } from '../../../components/tanduna/GitHubAccountLink';
import { Bar, ContentTitle, Group } from '../../../components/tanduna/LocationBar';
import { ProfileSettingsForm } from '../../../components/tanduna/ProfileSettingsForm';
import { requireActor } from '../../../lib/actor';
import { navigationViewer } from '../../../lib/navigation-viewer';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { PROFILE_SETTINGS_PATH, fromPublicProfile, publicProfilePath } from '../../../lib/profile-form';
import { getPublicProfile } from '../../../lib/scoped';
import { readProfileAction, saveProfileAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Profile settings · Tanduna' };

export default async function ProfileSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ github?: string | string[] }>;
}) {
  const user = await requireActor(PROFILE_SETTINGS_PATH);
  const app = await getApp();
  const { github } = await searchParams;
  const [profile, identity, viewer] = await Promise.all([
    loadOrNotFound(() => getPublicProfile(app, user.username)),
    app.getSourceControlIdentity(user.id),
    navigationViewer(user),
  ]);
  const profileHref = publicProfilePath(profile.username);

  return (
    <AppFrame viewer={viewer}>
      <Bar
        crumbs={[{ label: 'Home', href: '/me' }, { label: 'Profile' }]}
        actions={
          <Link href={profileHref} className="td-btn td-btn-ghost td-btn-sm">
            View profile
          </Link>
        }
      />
      <main className="td-content td-content-narrow td-settings">
        <ContentTitle title="Profile" sub={<span className="font-mono">@{profile.username}</span>} />
        <ProfileSettingsForm
          action={saveProfileAction}
          reload={readProfileAction}
          initial={fromPublicProfile(profile)}
          limits={{ ...PROFILE_DETAILS_LIMITS }}
        />
        <Group id="github-account-title" title="GitHub account" anchorTarget>
          <GitHubAccountLink
            login={identity?.login ?? null}
            enabled={process.env.GITHUB_CONNECTION_MODE === 'live'}
            callbackStatus={typeof github === 'string' ? github : null}
          />
        </Group>
      </main>
    </AppFrame>
  );
}
