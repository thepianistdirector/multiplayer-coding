import Link from 'next/link';
import { AppNavLinks } from '../../../components/tanduna/AppNav';
import { Empty } from '../../../components/tanduna/Empty';
import { AppFrame, SiteFrame } from '../../../components/tanduna/Frame';
import { Bar, ContentTitle, Group } from '../../../components/tanduna/LocationBar';
import { StatusTag, Tag } from '../../../components/tanduna/Tag';
import { formatDate } from '../../../components/tanduna/labels';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadMyQuests, type MyQuestRow } from '../../../lib/my-quests';
import { listActorProjects } from '../../../lib/scoped';

export default async function MyQuestsPage() {
  const user = await currentActor();
  if (!user) {
    return (
      <SiteFrame viewer={null}>
        <main className="td-page">
          <div className="max-w-lg">
            <h1 className="td-title !text-[24px] !leading-[30px]">Sign in to see your quests</h1>
            <p className="td-sub">The quests you claim, with their pull requests and Gauntlet verdicts, are listed here.</p>
            <div className="td-form-actions mt-5">
              <Link href="/auth/sign-in" className="td-btn td-btn-primary">
                Sign in
              </Link>
              <Link href="/quests" className="td-btn">
                Browse quests
              </Link>
            </div>
          </div>
        </main>
      </SiteFrame>
    );
  }
  const app = await getApp();
  const [projects, rows] = await Promise.all([listActorProjects(app, user.id), loadMyQuests(app, user.id)]);
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );
  const open = rows.filter((row) => row.status !== 'DONE' && row.status !== 'CANCELLED');
  const closed = rows.filter((row) => row.status === 'DONE' || row.status === 'CANCELLED');

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'My quests' }]} />
      <main className="td-content">
        <ContentTitle title="My quests" sub="Quests you claimed, with the pull request and Gauntlet verdict of each." />
        <Group id="open-quests-title" title="Open" count={open.length}>
          {open.length > 0 ? (
            <QuestList rows={open} />
          ) : (
            <Empty
              align="start"
              title="You hold no open quest."
              body="Pick one from the board and claim it on its page."
              actions={
                <Link href="/quests" className="td-btn td-btn-sm">
                  Browse quests
                </Link>
              }
            />
          )}
        </Group>
        {closed.length > 0 ? (
          <Group id="closed-quests-title" title="Done or cancelled" count={closed.length}>
            <QuestList rows={closed} />
          </Group>
        ) : null}
      </main>
    </AppFrame>
  );
}

function QuestList({ rows }: { rows: MyQuestRow[] }) {
  return (
    <ul className="td-list">
      {rows.map((row) => (
        <li key={row.taskId} className="td-row">
          <div className="td-row-main">
            <Link href={`/projects/${row.projectSlug}/tasks/${row.taskId}`} className="td-row-title">
              {row.title}
            </Link>
            <p className="td-row-sub">
              {row.projectName} · claimed {formatDate(row.claimedAt)}
            </p>
          </div>
          <div className="td-row-meta">
            <StatusTag kind="task" status={row.status} />
            <PullCell pull={row.pull} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function PullCell({ pull }: { pull: MyQuestRow['pull'] }) {
  if (pull === 'unavailable') return <span className="text-[12px] text-[var(--text-muted)]">Pull requests could not be read</span>;
  if (!pull) return <span className="text-[12px] text-[var(--text-muted)]">No pull request yet</span>;
  return (
    <>
      <a href={pull.htmlUrl} className="td-link font-mono text-[12px]" target="_blank" rel="noreferrer">
        PR #{pull.number}
        {pull.state === 'open' ? '' : ` · ${pull.state}`}
      </a>
      <Tag tone={pull.verdict.tone}>{pull.verdict.label}</Tag>
    </>
  );
}
