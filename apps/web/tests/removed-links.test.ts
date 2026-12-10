import { expect, it } from 'vitest';
import nextConfig from '../next.config';

// Saved notifications and bookmarks still point at pages that were deleted (#203).
it('sends old chat, poll, project home, quest list, guide, My quests and Explore links to a page that exists', async () => {
  const redirects = await nextConfig.redirects!();
  expect(redirects).toEqual([
    { source: '/p/:projectSlug', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/channels/:id', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/threads/:id', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/proposals/:path*', destination: '/projects/:projectSlug/roadmap', permanent: false },
    { source: '/p/:projectSlug/tasks', destination: '/projects/:projectSlug/quests', permanent: false },
    { source: '/p/:projectSlug/tasks/new', destination: '/projects/:projectSlug/quests/new', permanent: false },
    { source: '/guide', destination: '/docs', permanent: false },
    { source: '/guide/:section', destination: '/docs/:section', permanent: false },
    { source: '/app/quests', destination: '/app', permanent: false },
    { source: '/explore', destination: '/projects', permanent: false },
  ]);
});
