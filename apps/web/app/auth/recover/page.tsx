import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthRecoverForm } from '../../../components/tanduna/AuthRecoverForm';
import { AuthShell, readAuthMode } from '../../../components/tanduna/AuthShell';

export const metadata: Metadata = {
  title: 'Reset your password · Tanduna',
};

/**
 * This page reads AUTH_MODE at request time and nothing else, so Next would
 * otherwise prerender it once at build and freeze whichever mode the build ran
 * in. The other account pages read the session cookie and are dynamic already;
 * this one is made dynamic explicitly so its mode always agrees with the server.
 */
export const dynamic = 'force-dynamic';

export default function RecoverPage() {
  const mode = readAuthMode();
  // Clerk's sign-in carries its own password reset.
  if (mode === 'clerk') redirect('/auth/sign-in');

  if (mode === 'local') {
    return (
      <AuthShell
        title="Password recovery is off on this server"
        lede="This is a local review server. Review accounts share one password and no email is sent."
      >
        <div className="td-form-actions mt-7 justify-center">
          <Link href="/auth/sign-in" className="td-btn td-btn-hero">
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      lede="Enter your email and we will send a link to get back in."
      footer={
        <p>
          Remembered it? <Link href="/auth/sign-in">Sign in</Link>
        </p>
      }
    >
      <AuthRecoverForm />
    </AuthShell>
  );
}
