import Link from 'next/link';
import { SiteFrame, type Viewer } from '../components/tanduna/Frame';
import { RevealOnMount } from '../components/tanduna/RevealOnMount';
import { currentActor } from '../lib/actor';
import { navigationViewer } from '../lib/navigation-viewer';

/*
 * One 404 for missing and private pages alike (lib/not-found collapses both), so
 * it says nothing about whether something exists. It keeps the site frame so a
 * visitor can carry on from the header.
 */
async function viewerOrNull(): Promise<Viewer> {
  try {
    const user = await currentActor();
    return await navigationViewer(user);
  } catch {
    return null;
  }
}

export default async function NotFound() {
  const viewer = await viewerOrNull();
  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <RevealOnMount>
          <div className="td-wrap td-notfound">
            <section className="td-notfound-ticket" aria-labelledby="notfound-title">
              <div className="td-notfound-body">
                <p className="td-notfound-kicker">Error 404</p>
                <h1 id="notfound-title">Page unavailable</h1>
                <p>Check the address. The page may be private or no longer available.</p>
                <p className="td-empty-actions td-notfound-actions">
                  <Link href="/" className="td-btn td-btn-primary">
                    Home
                  </Link>
                  <Link href="/quests" className="td-btn">
                    Browse quests
                  </Link>
                  <Link href="/projects" className="td-btn">
                    Projects
                  </Link>
                </p>
              </div>
              <div className="td-notfound-stub" aria-hidden="true">
                <span>No entry</span>
                <b>404</b>
              </div>
            </section>
          </div>
        </RevealOnMount>
      </main>
    </SiteFrame>
  );
}
