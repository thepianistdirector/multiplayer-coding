'use client';

import Link from 'next/link';

/*
 * Shown when a page fails while rendering, for example when the database refuses connections.
 * It says what happened in one line, offers a retry and the pages that need no live data, and never
 * shows the error itself: in production Next.js only passes an opaque digest.
 */
// Try again reloads the URL: reset() alone re-renders the same failed server response.
export default function PageError() {
  return (
    <main className="td-page">
      <div className="td-wrap td-notfound">
        <section className="td-notfound-ticket" aria-labelledby="error-title">
          <div className="td-notfound-body">
            <p className="td-notfound-kicker">Error 500</p>
            <h1 id="error-title">This page could not load.</h1>
            <p>Live data is not answering right now. Try again in a moment.</p>
            <p className="td-empty-actions td-notfound-actions">
              <button type="button" className="td-btn td-btn-primary" onClick={() => window.location.reload()}>
                Try again
              </button>
              <Link href="/how-it-works" className="td-btn">
                How it works
              </Link>
              <Link href="/guide" className="td-btn">
                Guide
              </Link>
            </p>
          </div>
          <div className="td-notfound-stub" aria-hidden="true">
            <span>Delayed</span>
            <b>500</b>
          </div>
        </section>
      </div>
    </main>
  );
}
