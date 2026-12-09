import Link from 'next/link';
import { PROFILE_DETAILS_LIMITS } from '@multiplayer/server';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { GitHubAccountLink } from '../../../../components/tanduna/GitHubAccountLink';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { ProfileSettingsForm } from '../../../../components/tanduna/ProfileSettingsForm';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { fromPublicProfile, publicProfilePath } from '../../../../lib/profile-form';
import { getPublicProfile, listActorProjects } from '../../../../lib/scoped';
import { readProfileAction, saveProfileAction } from './actions';

export default async function ProfileSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ github?: string | string[] }>;
}) {
  const user = await requireActor();
  const app = await getApp();
  const { github } = await searchParams;
  const [projects, profile, identity] = await Promise.all([
    loadOrNotFound(() => listActorProjects(app, user.id)),
    loadOrNotFound(() => getPublicProfile(app, user.username)),
    app.getSourceControlIdentity(user.id),
  ]);
  const viewer = { displayName: user.displayName, username: user.username };
  const profileHref = publicProfilePath(profile.username);
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar
        crumbs={[{ label: 'Home', href: '/app' }, { label: 'Profile' }]}
        actions={
          <Link href={profileHref} className="td-btn td-btn-ghost td-btn-sm">
            View
          </Link>
        }
      />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Profile" sub={<span className="font-mono">@{profile.username}</span>} />
        <ProfileSettingsForm
          action={saveProfileAction}
          reload={readProfileAction}
          initial={fromPublicProfile(profile)}
          limits={{ ...PROFILE_DETAILS_LIMITS }}
        />
        <Group id="github-account-title" title="GitHub account">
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
