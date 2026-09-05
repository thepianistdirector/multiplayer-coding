import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import { Empty } from '../../../components/tanduna/Empty';
import { SiteFrame } from '../../../components/tanduna/Frame';
import { Icon } from '../../../components/tanduna/Icon';
import { JamRegisterForm } from '../../../components/tanduna/JamRegisterForm';
import { Bar, ContentTitle, Group, Seg, ViewBar } from '../../../components/tanduna/LocationBar';
import { Tag } from '../../../components/tanduna/Tag';
import { plural } from '../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import {
  formatJamMoment,
  getJamTiming,
  readJamProjectId,
  type JamRegistrationState,
} from '../../../lib/jam-form';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../lib/not-found';
import { getJamBySlug, listActorProjects, listOwnJamTeams } from '../../../lib/scoped';

async function register(_previous: JamRegistrationState, formData: FormData): Promise<JamRegistrationState> {
  'use server';
  const jamId = String(formData.get('jamId'));
  const projectId = readJamProjectId(formData);
  if (!projectId) return { status: 'invalid', message: 'Choose a project to register.', projectId };

  const user = await requireActor();
  const app = await getApp();
  const projects = await loadOrNotFound(() => listActorProjects(app, user.id));
  const project = projects.find((item) => item.id === projectId);
  if (!project) {
    return { status: 'rejected', message: 'That project is no longer available to your account.', projectId };
  }

  const registered = await loadOrNotFoundAsync(() =>
    app.registerJamTeam(user.id, jamId, `${user.username}-team`, projectId),
  ).then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!registered.ok) {
    if (isDomainError(registered.error)) {
      return {
        status: 'rejected',
        message: registered.error.message || 'The server did not accept the team registration.',
        projectId,
      };
    }
    throw registered.error;
  }

  await saveApp(app);
  revalidatePath('/jams');
  return { status: 'saved', projectId, projectName: project.name, projectSlug: project.slug };
}

export default async function JamDetail({ params }: { params: Promise<{ jamSlug: string }> }) {
  const { jamSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { jam, tracks, gallery } = await loadOrNotFound(() => getJamBySlug(app, jamSlug));
  const [projects, ownTeams] = user
    ? await Promise.all([
        loadOrNotFound(() => listActorProjects(app, user.id)),
        loadOrNotFound(() => listOwnJamTeams(app, user.id, jam.id)),
      ])
    : [[], []];
  const ownTeamByProject = new Map(ownTeams.map((team) => [team.projectId, team]));
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const timing = getJamTiming(jam.startsAt, jam.endsAt, Date.now());

  return (
    <SiteFrame viewer={viewer}>
      <Bar
        crumbs={[{ label: 'Build jams', href: '/jams' }, { label: jam.name }]}
        actions={
          <Link href={`/jams/${jam.slug}/submissions`} className="td-btn td-btn-sm">
            <Icon name="external" size={14} />
            View submissions
          </Link>
        }
      />
      <ViewBar>
        <Seg
          label="Build jam sections"
          items={[
            { label: 'Overview', href: `/jams/${jam.slug}`, current: true },
            {
              label: 'Submissions',
              href: `/jams/${jam.slug}/submissions`,
              current: false,
              count: gallery.length,
            },
          ]}
        />
      </ViewBar>
      <main className="td-content td-content-wide">
        <ContentTitle title={jam.name} sub={jam.description} tags={<Tag tone={timing.tone}>{timing.label}</Tag>} />

        <div className="td-split">
          <div className="min-w-0">
            <Group id="jam-tracks" title="Tracks" count={tracks.length}>
              {tracks.length > 0 ? (
                <ul className="td-list">
                  {tracks.map((track) => (
                    <li key={track.id} className="td-row">
                      <Icon name="hash" className="shrink-0 text-[var(--text-muted)]" />
                      <div className="td-row-main">
                        <p className="td-row-title m-0">{track.name}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No tracks published." body="The host has not added tracks to this build jam." />
              )}
            </Group>

            <Group id="jam-enter" title="Enter the jam">
              {user ? (
                <JamRegisterForm
                  action={register}
                  jamId={jam.id}
                  projects={projects.map((project) => ({
                    id: project.id,
                    name: project.name,
                    slug: project.slug,
                    registration: ownTeamByProject.get(project.id) ?? null,
                  }))}
                />
              ) : (
                <Empty
                  title="Sign in to register a team."
                  body="Choose one of your Tanduna projects after signing in."
                  actions={
                    <Link href="/auth/sign-in" className="td-btn td-btn-sm td-btn-primary">
                      Sign in
                    </Link>
                  }
                />
              )}
            </Group>
          </div>

          <aside aria-label="Build jam details">
            <Group id="jam-schedule" title="Schedule">
              <dl className="td-props">
                <dt>Status</dt>
                <dd>
                  <Tag tone={timing.tone}>{timing.label}</Tag>
                </dd>
                <dt>Starts</dt>
                <dd>
                  <time dateTime={new Date(jam.startsAt).toISOString()}>{formatJamMoment(jam.startsAt)} UTC</time>
                </dd>
                <dt>Ends</dt>
                <dd>
                  <time dateTime={new Date(jam.endsAt).toISOString()}>{formatJamMoment(jam.endsAt)} UTC</time>
                </dd>
                <dt>Submissions</dt>
                <dd>{plural(gallery.length, 'submission')}</dd>
              </dl>
            </Group>
          </aside>
        </div>
      </main>
    </SiteFrame>
  );
}
