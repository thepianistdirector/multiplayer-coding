import Link from 'next/link';
import { AuthShell } from '../../../components/tanduna/AuthShell';
import { ProjectCreationReturn } from '../../../components/tanduna/ProjectCreationReturn';
import { currentActor } from '../../../lib/actor';
import { parseCallbackAttempt } from '../../../lib/project-creation-return';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'GitHub connection · Tanduna' };

function GenericConnectionError() {
  return (
    <AuthShell title="GitHub didn’t connect" lede="Choose the connection you need. If your session ended, sign in first." wide>
      <div className="td-box grid gap-6">
        <section className="grid justify-items-start gap-2">
          <h2 className="text-xl">Your account</h2>
          <p>Open Profile settings to link GitHub. A GitHub account can only link to one Tanduna account.</p>
          <Link href="/me/settings" className="td-btn">Profile settings</Link>
        </section>
        <section className="grid justify-items-start gap-2">
          <h2 className="text-xl">A repository</h2>
          <p>Open the project’s settings and choose Find my repositories.</p>
          <Link href="/me" className="td-btn">Open workspace</Link>
        </section>
        <div className="td-form-actions">
          <Link href="/auth/sign-in" className="td-btn td-btn-ghost">Sign in</Link>
          <Link href="/docs/start-a-project" className="td-link">Connection guide</Link>
        </div>
      </div>
    </AuthShell>
  );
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
