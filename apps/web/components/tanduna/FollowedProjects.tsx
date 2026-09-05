import Link from 'next/link';
import type { Project } from '@multiplayer/server';
import { Empty } from './Empty';
import { Group } from './LocationBar';
import { ProjectListItem } from './ProjectListItem';

export function FollowedProjects({ projects }: { projects: readonly Project[] }) {
  return (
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
  );
}
