import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { authReturnEntry, conversationReturnPath } from '../../../lib/auth-return';
import { cancelConversationReturn } from '../sign-in/actions';
import { AuthOnboarding } from '../../../components/tanduna/AuthOnboarding';
import { AuthShell } from '../../../components/tanduna/AuthShell';
import { AuthUsernameForm } from '../../../components/tanduna/AuthUsernameForm';
import { SiteFrame } from '../../../components/tanduna/Frame';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { listActorProjects } from '../../../lib/scoped';

export const metadata: Metadata = {
  title: 'First steps · Tanduna',
};

/**
 * Where a successful sign-in lands when the server chooses onboarding. A new
 * account (no claimed username yet) gets the username form first; once the
 * server has recorded the claim, the page shows the orientation: what Tanduna is
 * for and the three ways to begin. Every fact comes from the saved account.
 */
export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = conversationReturnPath((await searchParams).next);
  const user = await currentActor();
  if (!user) {
    return (
      <AuthShell title="Sign in to continue" lede="First steps are shown once you are signed in.">
        <div className="td-form-actions mt-7 justify-center">
          <Link href={authReturnEntry('/auth/sign-in', next)} className="td-btn td-btn-hero">
            Sign in
          </Link>
          <Link href="/guide" className="td-btn td-btn-lg">
            Read the guide
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (user.usernameClaimedAt === null) {
    return (
      <AuthShell
        title="Choose your username"
        lede="This is how other members and maintainers will see you. You can read projects without one, but joining, posting and voting show your name."
        footer={
          <div>
            Not now? <Link href="/explore">Explore projects</Link> first; this step waits for you. {next ? <form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning to the conversation</button></form> : null}
          </div>
        }
      >
        <AuthUsernameForm nextPath={next} initialUsername={user.username} email={user.email} />
      </AuthShell>
    );
  }

  if (next) redirect(next);

  const app = await getApp();
  const projects = await listActorProjects(app, user.id);
  const viewer = { displayName: user.displayName, username: user.username };
  return (
    <SiteFrame viewer={viewer}>
      <AuthOnboarding displayName={user.displayName} username={user.username} projectCount={projects.length} />
    </SiteFrame>
  );
}
