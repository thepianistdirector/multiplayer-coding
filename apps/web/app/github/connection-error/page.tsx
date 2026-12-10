import Link from 'next/link';
import { AuthShell } from '../../../components/tanduna/AuthShell';
import { ProjectCreationReturn } from '../../../components/tanduna/ProjectCreationReturn';
import { currentActor } from '../../../lib/actor';
import { parseCallbackAttempt } from '../../../lib/project-creation-return';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'GitHub connection · Tanduna' };

function GenericConnectionError() {
  return <AuthShell title="GitHub connection was not completed" lede="Linking your account: open Profile settings and try again. A GitHub account links to one Tanduna account only. Connecting a repository: return to your project and choose Find my repositories. If your Tanduna session ended, sign in first.">
    <div className="td-form-actions mt-7 justify-center">
      <Link href="/app" className="td-btn td-btn-primary">Open workspace</Link>
      <Link href="/app/settings/profile" className="td-btn">Profile settings</Link>
      <Link href="/auth/sign-in" className="td-btn">Sign in</Link>
      <Link href="/guide/start-a-project" className="td-btn td-btn-ghost">Connection guide</Link>
    </div>
  </AuthShell>;
}

/**
 * A failed or thrown GitHub callback lands here, with the bounded OAuth state as
 * `attempt` when the callback carried one. A signed-in actor whose tab holds the
 * creation record for exactly that attempt is returned to the creation they left,
 * with a failed status and the retained draft. Everyone and everything else gets
 * the generic answer: the attempt alone chooses neither a purpose nor a target.
 */
export default async function GitHubConnectionError({ searchParams }: { searchParams: Promise<{ attempt?: string }> }) {
  const query = await searchParams;
  const callback = parseCallbackAttempt({ attempt: query.attempt, github: 'failed' });
  if (!callback) return <GenericConnectionError />;
  let actorId: string | null = null;
  try {
    actorId = (await currentActor())?.id ?? null;
  } catch {
    actorId = null;
  }
  if (!actorId) return <GenericConnectionError />;
  return <ProjectCreationReturn attempt={callback.attempt} status="failed" actorId={actorId} fallback={<GenericConnectionError />} />;
}
