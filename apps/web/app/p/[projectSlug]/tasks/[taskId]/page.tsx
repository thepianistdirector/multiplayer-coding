import { redirect } from 'next/navigation';

/**
 * A quest has one page, /projects/:projectSlug/tasks/:taskId. Old links and the return trips
 * from the edit, close and requirements routes land there with their notice.
 */
export default async function WorkspaceTaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, taskId } = await params;
  const { notice } = await searchParams;
  const query = typeof notice === 'string' ? `?notice=${encodeURIComponent(notice)}` : '';
  redirect(`/projects/${encodeURIComponent(projectSlug)}/tasks/${encodeURIComponent(taskId)}${query}`);
}
