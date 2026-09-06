import Link from 'next/link';
import type { Project } from '@multiplayer/server';
import type { FollowedPublicationPreview } from '../../lib/followed-project-publications';
import { formatMoment } from './PollPolicy';
import { Empty } from './Empty';
import { Group } from './LocationBar';
import { ProjectListItem } from './ProjectListItem';

export function FollowedProjects({ projects, publications }: { projects: readonly Project[]; publications?: FollowedPublicationPreview }) {
  return (
    <>
    <Group id="followed-projects-title" title="Followed projects" count={projects.length} href="/explore" hrefLabel="Explore projects">
      {projects.length ? (
        <ul className="td-list">
          {projects.map((project) => <ProjectListItem key={project.id} project={project} href={`/projects/${project.slug}`} />)}
        </ul>
      ) : (
        <Empty
          title="No followed public projects to show."
          body="Follow a public project to keep it here."
          actions={<Link href="/explore" className="td-btn td-btn-sm td-btn-primary">Explore projects</Link>}
        />
      )}
    </Group>
    {projects.length > 0 && publications ? <Group id="followed-publications-title" title="Published plans from followed projects">
      {publications.totalProjects > publications.checkedProjects ? <p className="td-muted mb-3 text-sm">Checking the first {publications.checkedProjects} of your {publications.totalProjects} followed projects listed above.</p> : null}
      {publications.failedProjects > 0 ? <p className="mb-3 text-sm">{publications.failedProjects === publications.checkedProjects ? 'Published plans could not be loaded.' : 'Some followed projects could not be checked.'} <a href="/app" className="underline underline-offset-4">Reload Home to retry</a>.</p> : null}
      {publications.items.length > 0 ? <ul className="td-list">
        {publications.items.map(item => <li key={item.id} className="td-row">
          <div className="td-row-main">
            <p className="td-row-sub !whitespace-normal">{item.projectName} · Task plan published</p>
            <Link href={item.href} className="td-row-title underline underline-offset-4">{item.title}</Link>
            <p className="td-row-facts"><span>{item.taskCount} {item.taskCount === 1 ? 'task' : 'tasks'}</span><span><time dateTime={new Date(item.publishedAt).toISOString()}>{formatMoment(item.publishedAt)}</time></span></p>
          </div>
        </li>)}
      </ul> : publications.failedProjects === 0 ? <Empty title="No published plans in this preview." body="Published task plans from these projects will appear here. Following a project does not join it." /> : null}
    </Group> : null}
    </>
  );
}
