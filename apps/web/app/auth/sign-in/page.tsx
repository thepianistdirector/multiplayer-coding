import type { Metadata } from 'next';
import Link from 'next/link';
import { DEMO_PASSWORD } from '@multiplayer/server';
import { AuthShell, readAuthMode } from '../../../components/tanduna/AuthShell';
import { AuthSignInForm, type DemoAccount } from '../../../components/tanduna/AuthSignInForm';
import { afterAuthDestination, authReturnEntry, conversationReturnPath } from '../../../lib/auth-return';
import { cancelConversationReturn } from './actions';
import { currentActor } from '../../../lib/actor';

export const metadata: Metadata = {
  title: 'Sign in · Tanduna',
  description: 'Sign in to join projects, discuss, vote and take tasks with your own coding agent.',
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

  const next = conversationReturnPath(params.next);

  if (user) {
    const needsUsername = user.usernameClaimedAt === null;
    return (
      <AuthShell
        title={`Signed in as ${user.displayName}`}
        lede={needsUsername ? 'Your account still needs a username.' : 'You already have a session on this browser.'}
      >
        {next ? <div className="td-notice"><p>Return to the conversation after completing sign-in.</p><form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form></div> : null}
        <div className="td-form-actions mt-7 justify-center">
          {needsUsername ? (
            <Link href={afterAuthDestination(user, next)} className="td-btn td-btn-hero">
              Choose a username
            </Link>
          ) : (
            <Link href={afterAuthDestination(user, next)} className="td-btn td-btn-hero">
              {next ? 'Return to conversation' : 'Open your home'}
            </Link>
          )}
          <Link href="/explore" className="td-btn td-btn-lg">
            Explore projects
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in to Tanduna"
      lede={
        mode === 'supabase'
          ? 'Join projects, discuss and vote, and take tasks with your own coding agent.'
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
      {next ? <div className="td-notice mb-5"><p>After signing in, return to this conversation to join and write. <Link href={next}>View conversation</Link></p><form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form></div> : null}
      <AuthSignInForm nextPath={next} mode={mode} demoAccounts={mode === 'local' ? localReviewAccounts() : null} />
    </AuthShell>
  );
}
