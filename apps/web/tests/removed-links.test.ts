import { expect, it } from 'vitest';
import nextConfig from '../next.config';

// Saved notifications and bookmarks still point at pages that were deleted (#203).
it('sends old chat, poll, roadmap, project home and settings, members, quest, guide, My quests and Explore links to a page that exists', async () => {
  const redirects = await nextConfig.redirects!();
  expect(redirects).toEqual([
    { source: '/p/:projectSlug', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/channels/:id', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/threads/:id', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/proposals/:path*', destination: '/projects/:projectSlug', permanent: false },
    // The roadmap is the project page now.
    { source: '/projects/:projectSlug/roadmap', destination: '/projects/:projectSlug', permanent: false },
    { source: '/p/:projectSlug/tasks/:path*', destination: '/projects/:projectSlug/quests/:path*', permanent: false },
    { source: '/projects/:projectSlug/tasks/:path*', destination: '/projects/:projectSlug/quests/:path*', permanent: false },
    { source: '/p/:projectSlug/members', destination: '/projects/:projectSlug/members', permanent: false },
    { source: '/p/:projectSlug/:page(details|story|images)', destination: '/projects/:projectSlug/settings/:page', permanent: false },
    { source: '/guide', destination: '/docs', permanent: false },
    { source: '/guide/:section', destination: '/docs/:section', permanent: false },
    { source: '/app', destination: '/me', permanent: false },
    { source: '/app/quests', destination: '/me', permanent: false },
    { source: '/app/inbox', destination: '/me/inbox', permanent: false },
    { source: '/app/settings/profile', destination: '/me/settings', permanent: false },
    { source: '/app/projects/new', destination: '/new', permanent: false },
    { source: '/app/review', destination: '/review', permanent: false },
    { source: '/explore', destination: '/projects', permanent: false },
  ]);
});
