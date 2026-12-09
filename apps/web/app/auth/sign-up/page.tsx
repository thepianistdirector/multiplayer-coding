import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell, readAuthMode } from '../../../components/tanduna/AuthShell';
import { AuthSignUpForm } from '../../../components/tanduna/AuthSignUpForm';
import { afterAuthDestination, authReturnEntry, authReturnPath } from '../../../lib/auth-return';
import { cancelConversationReturn } from '../sign-in/actions';
import { currentActor } from '../../../lib/actor';
import { ClerkAuthPanel } from '../../../components/tanduna/ClerkAuthPanel';

export const metadata: Metadata = {
  title: 'Create an account · Tanduna',
  description: 'Create a free Tanduna account to join projects, vote and take quests with your coding agent.',
};

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = authReturnPath((await searchParams).next);
  const mode = readAuthMode();
  const user = await currentActor();

  if (user) {
    return (
      <AuthShell
        title={`Signed in as ${user.displayName}`}
        lede={
          user.usernameClaimedAt === null
            ? 'Your account exists and still needs a username.'
            : 'You already have an account on this browser.'
        }
      >
        <div className="td-form-actions mt-7 justify-center">
          {user.usernameClaimedAt === null ? (
            <Link href={authReturnEntry('/auth/onboarding', next)} className="td-btn td-btn-hero">
              Choose a username
            </Link>
          ) : (
            <>
              <Link href={afterAuthDestination(user, next)} className="td-btn td-btn-hero">
                {next ? 'Continue' : 'Open your home'}
              </Link>
              <Link href={authReturnEntry('/auth/onboarding', next)} className="td-btn td-btn-lg">
                First steps
              </Link>
            </>
          )}
        </div>
      </AuthShell>
    );
  }

  if (mode === 'clerk') {
    return (
      <AuthShell title="Create your Tanduna account" lede="Join projects, vote and take quests with your own coding agent.">
        <ClerkAuthPanel
          publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? ''}
          mode="sign-up"
          next={next}
          signedOut={false}
        />
      </AuthShell>
    );
  }

  if (mode === 'local') {
    return (
      <AuthShell
        title="Account creation is off on this server"
        lede="This is a local review server. It signs in seeded accounts only and sends no email."
      >
        <div className="td-form-actions mt-7 justify-center">
          <Link href={authReturnEntry('/auth/sign-in', next)} className="td-btn td-btn-hero">
            Use a review account
          </Link>
          <Link href="/explore" className="td-btn td-btn-lg">
            Explore projects
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your Tanduna account"
      lede="Free. Join projects, discuss and vote, and take quests with your own coding agent."
      footer={
        <p>
          Already have an account? <Link href={authReturnEntry('/auth/sign-in', next)}>Sign in</Link>
        </p>
      }
    >
      {next ? <div className="td-notice mb-5"><p>Continue after confirming your account and username. <Link href={next}>Back</Link></p><form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form></div> : null}
      <AuthSignUpForm nextPath={next} />
    </AuthShell>
  );
}
