import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell, readAuthMode } from '../../../components/tanduna/AuthShell';
import { AuthSignUpForm } from '../../../components/tanduna/AuthSignUpForm';
import { currentActor } from '../../../lib/actor';

export const metadata: Metadata = {
  title: 'Create an account · Tanduna',
  description: 'Create a free Tanduna account to join projects, vote and take tasks with your coding agent.',
};

export default async function SignUpPage() {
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
            <Link href="/auth/onboarding" className="td-btn td-btn-hero">
              Choose a username
            </Link>
          ) : (
            <>
              <Link href="/app" className="td-btn td-btn-hero">
                Open your home
              </Link>
              <Link href="/auth/onboarding" className="td-btn td-btn-lg">
                First steps
              </Link>
            </>
          )}
        </div>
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
          <Link href="/auth/sign-in" className="td-btn td-btn-hero">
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
      lede="Free. Join projects, discuss and vote, and take tasks with your own coding agent."
      footer={
        <p>
          Already have an account? <Link href="/auth/sign-in">Sign in</Link>
        </p>
      }
    >
      <AuthSignUpForm />
    </AuthShell>
  );
}
