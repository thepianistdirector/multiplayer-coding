import type { Metadata } from 'next';
import Link from 'next/link';
import { DEMO_PASSWORD } from '@multiplayer/server';
import { AuthShell, readAuthMode } from '../../../components/tanduna/AuthShell';
import { AuthSignInForm, type DemoAccount } from '../../../components/tanduna/AuthSignInForm';
import { afterAuthDestination, authReturnEntry, authReturnPath } from '../../../lib/auth-return';
import { cancelConversationReturn } from './actions';
import { currentActor } from '../../../lib/actor';
import { ClerkAuthPanel } from '../../../components/tanduna/ClerkAuthPanel';

export const metadata: Metadata = {
  title: 'Sign in · Tanduna',
  description: 'Sign in to join projects, discuss, vote and take quests with your own coding agent.',
};

/**
 * Seeded review accounts, offered only when the server runs the local mode.
 * The list mirrors the seed and the local development notes; nothing here is
 * shown when AUTH_MODE=supabase.
 */
function localReviewAccounts(): DemoAccount[] {
  return [
    { email: 'alice@local.test', password: DEMO_PASSWORD, role: 'Builder, not yet a member' },
    { email: 'bob@local.test', password: DEMO_PASSWORD, role: 'Neon Colony maintainer' },
    { email: 'reviewer@local.test', password: DEMO_PASSWORD, role: 'Neon Colony reviewer' },
    { email: 'observer@local.test', password: DEMO_PASSWORD, role: 'Neon Colony observer' },
    { email: 'founder@local.test', password: DEMO_PASSWORD, role: 'Project Aster owner' },
    { email: 'sponsor@local.test', password: DEMO_PASSWORD, role: 'Jam sponsor' },
    { email: 'moderator@local.test', password: DEMO_PASSWORD, role: 'Platform admin' },
  ];
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[]; next?: string | string[] }> }) {
  const mode = readAuthMode();
  const [user, params] = await Promise.all([currentActor(), searchParams]);

  const next = authReturnPath(params.next);

  if (user) {
    const needsUsername = user.usernameClaimedAt === null;
    return (
      <AuthShell
        title={`Signed in as ${user.displayName}`}
        lede={needsUsername ? 'Your account still needs a username.' : 'You already have a session on this browser.'}
      >
        {next ? <div className="td-notice"><p>Continue where you left off.</p><form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form></div> : null}
        <div className="td-form-actions mt-7 justify-center">
          {needsUsername ? (
            <Link href={afterAuthDestination(user, next)} className="td-btn td-btn-hero">
              Choose a username
            </Link>
          ) : (
            <Link href={afterAuthDestination(user, next)} className="td-btn td-btn-hero">
              {next ? 'Continue' : 'Open your home'}
            </Link>
          )}
          <Link href="/explore" className="td-btn td-btn-lg">
            Explore projects
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (mode === 'clerk') {
    return (
      <AuthShell title="Sign in to Tanduna" lede="Welcome back.">
        {params.notice === 'signed-out' ? <p role="status" className="td-notice mb-5">You’re signed out.</p> : null}
        <ClerkAuthPanel
          publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? ''}
          mode="sign-in"
          next={next}
          signedOut={params.notice === 'signed-out'}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in to Tanduna"
      lede={
        mode === 'supabase'
          ? 'Welcome back.'
          : 'Local review server. Only seeded accounts can sign in here.'
      }
      footer={
        <p>
          New here? <Link href="/guide">Read how Tanduna works</Link>
          {mode === 'supabase' ? (
            <>
              {' '}
              or <Link href={authReturnEntry('/auth/sign-up', next)}>create an account</Link>.
            </>
          ) : (
            '.'
          )}
        </p>
      }
    >
      {params.notice === 'signed-out' ? (
        <p role="status" className="td-notice mb-5">You’re signed out.</p>
      ) : null}
      {next ? <div className="td-notice mb-5"><p>Continue where you left off. <Link href={next}>Back</Link></p><form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form></div> : null}
      <AuthSignInForm nextPath={next} mode={mode} demoAccounts={mode === 'local' ? localReviewAccounts() : null} />
    </AuthShell>
  );
}
