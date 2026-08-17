import { redirect } from 'next/navigation';
import type { User } from '@multiplayer/server';
import { getApp } from './app-instance';
import { readSessionToken } from './session';

export async function currentActor(): Promise<User | null> {
  const app = await getApp();
  return app.sessionUser(await readSessionToken());
}

export async function requireActor(): Promise<User> {
  const user = await currentActor();
  if (!user) redirect('/auth/sign-in');
  return user;
}
