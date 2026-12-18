import Link from 'next/link';
import { ReviewQueue } from '../../components/tanduna/ReviewQueue';
import { AppFrame } from '../../components/tanduna/Frame';
import { AuthShell } from '../../components/tanduna/AuthShell';
import { Bar } from '../../components/tanduna/LocationBar';
import { currentActor } from '../../lib/actor';
import { authReturnEntry } from '../../lib/auth-return';
import { navigationViewer, pendingReviews } from '../../lib/navigation-viewer';
import { readQueuePage } from '../../lib/review-queue';
import { getApp } from '../../lib/app-instance';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Review · Tanduna' };

/** Pull requests that passed the Gauntlet in the viewer's projects, longest wait first. */
export default async function ReviewPage({ searchParams }: { searchParams?: Promise<{ after?: string | string[] }> } = {}) {
  const user = await currentActor();
  if (!user) {
    // The account screens' shell, not the site frame: the frame's own account links cannot carry the way back.
    return (
      <AuthShell title="Sign in to review" lede="Pull requests that passed the Gauntlet in your projects wait here.">
        <div className="td-form-actions mt-7 justify-center">
          <Link href={authReturnEntry('/auth/sign-in', '/review')} className="td-btn td-btn-hero">
            Sign in
          </Link>
          <Link href={authReturnEntry('/auth/sign-up', '/review')} className="td-btn td-btn-lg">
            Create account
          </Link>
        </div>
      </AuthShell>
    );
  }
  const app = await getApp();
  const { items, nextCursor, later } = await readQueuePage((page) => app.listReviewQueuePage(user.id, page), (await searchParams)?.after);
  // One page of a longer queue cannot count it; the whole queue on one page can.
  const count = later || nextCursor !== null ? await pendingReviews(user.id) : items.length;
  // The count is a second read. Suppress it if the queue has shrunk underneath us.
  const total = count !== null && count >= items.length ? count : null;
  const viewer = await navigationViewer(user, total);

  return (
    <AppFrame viewer={viewer}>
      <Bar crumbs={[{ label: 'Home', href: '/me' }, { label: 'Review' }]} />
      <ReviewQueue items={items} total={total} nextCursor={nextCursor} later={later} />
    </AppFrame>
  );
}
