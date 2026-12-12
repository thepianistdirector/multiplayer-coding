import { cache } from 'react';
import type { User } from '@multiplayer/server';
import type { Viewer } from '../components/tanduna/Frame';
import { getApp } from './app-instance';

type Account = Pick<User, 'id' | 'displayName' | 'username'>;

// React memoizes only within this server render. The count belongs to the signed-in actor.
export const pendingReviews = cache(async (userId: string): Promise<number | null> => {
  try {
    const app = await getApp();
    const count = await app.countReviewQueue(userId);
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  } catch {
    // Optional navigation data must not take the rest of the page down.
    return null;
  }
});

export function navigationViewer(user: Account, knownCount?: number | null): Promise<NonNullable<Viewer>>;
export function navigationViewer(user: Account | null): Promise<Viewer>;
export async function navigationViewer(user: Account | null, knownCount?: number | null): Promise<Viewer> {
  if (!user) return null;
  // Home or the complete global list can supply the same read. A failed read (null) is final.
  const count = knownCount === undefined ? await pendingReviews(user.id) : knownCount;
  return {
    displayName: user.displayName,
    username: user.username,
    ...(count !== null && count > 0 ? { reviewCount: count } : {}),
  };
}
