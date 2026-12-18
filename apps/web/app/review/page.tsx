import Link from 'next/link';
import { ReviewQueue } from '../../components/tanduna/ReviewQueue';
import { AppFrame, SiteFrame } from '../../components/tanduna/Frame';
import { Bar } from '../../components/tanduna/LocationBar';
import { currentActor } from '../../lib/actor';
import { authReturnEntry } from '../../lib/auth-return';
import { navigationViewer, pendingReviews } from '../../lib/navigation-viewer';
import { REVIEW_QUEUE_LIMIT } from '../../lib/review-queue';
import { getApp } from '../../lib/app-instance';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Review · Tanduna' };

/** Pull requests that passed the Gauntlet in the viewer's projects, longest wait first. */
export default async function ReviewPage() {
  const user = await currentActor();
  if (!user) {
    return (
      <SiteFrame viewer={null}>
        <main className="td-page">
          <div className="max-w-lg">
            <h1 className="td-title !text-[24px] !leading-[30px]">Sign in to review</h1>
            <p className="td-sub">Pull requests that passed the Gauntlet in your projects wait here.</p>
            <div className="td-form-actions mt-5">
              <Link href={authReturnEntry('/auth/sign-in', '/review')} className="td-btn td-btn-primary">
                Sign in
              </Link>
            </div>
          </div>
        </main>
      </SiteFrame>
    );
  }
  const app = await getApp();
  const items = await app.listReviewQueue(user.id);
  const count = items.length === REVIEW_QUEUE_LIMIT ? await pendingReviews(user.id) : items.length;
  // The count is a second read at the cap. Suppress it if the queue has shrunk underneath us.
  const total = count !== null && count >= items.length ? count : null;
  const viewer = await navigationViewer(user, total);

  return (
    <AppFrame viewer={viewer}>
      <Bar crumbs={[{ label: 'Home', href: '/me' }, { label: 'Review' }]} />
      <ReviewQueue items={items} total={total} />
    </AppFrame>
  );
}
