import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { authReturnEntry, CONVERSATION_RETURN_COOKIE, conversationReturnPath } from '../../../lib/auth-return';
import { cancelConversationReturn } from '../sign-in/actions';
import { AuthCallback } from '../../../components/tanduna/AuthCallback';
import { AuthShell } from '../../../components/tanduna/AuthShell';

export const metadata: Metadata = {
  title: 'Completing sign-in · Tanduna',
  robots: { index: false, follow: false },
};

/**
 * Landing point for the GitHub provider and for email confirmation and recovery
 * links. The client component reads what the link carried and asks the server
 * to establish the session; this page only frames it.
 */
export default async function CallbackPage() {
  const next = conversationReturnPath((await cookies()).get(CONVERSATION_RETURN_COOKIE)?.value);
  return (
    <AuthShell
      title="Finishing sign-in"
      lede="This page completes a GitHub sign-in, an email confirmation or a password recovery link."
      footer={
        <div>
          Stuck? <Link href={authReturnEntry('/auth/sign-in', next)}>Return to sign in</Link>{next ? <form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form> : null}
        </div>
      }
    >
      <AuthCallback nextPath={next} />
    </AuthShell>
  );
}
