'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { CONVERSATION_RETURN_COOKIE } from '../../../lib/auth-return';
import { sessionCookieOptions } from '../../../lib/session';

/** Cancel only the conversation destination; this does not change the signed-in account. */
export async function cancelConversationReturn(): Promise<void> {
  (await cookies()).set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
  redirect('/auth/sign-in');
}
