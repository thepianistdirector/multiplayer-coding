import { expect, it } from 'vitest';
import nextConfig from '../next.config';

// Saved notifications and bookmarks still point at pages that were deleted (#203).
it('sends old chat, poll and My quests links to a page that exists', async () => {
  const redirects = await nextConfig.redirects!();
  expect(redirects).toEqual([
    { source: '/p/:projectSlug/channels/:id', destination: '/p/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/threads/:id', destination: '/p/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/proposals/:path*', destination: '/projects/:projectSlug/roadmap', permanent: false },
    { source: '/app/quests', destination: '/app', permanent: false },
  ]);
});
