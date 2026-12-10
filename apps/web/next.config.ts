import type { NextConfig } from 'next';
import { nextSecurityHeaderSources } from './lib/security-headers';

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
  // pg picks its socket by export condition (pg-cloudflare's `workerd` build on Cloudflare Workers);
  // left to Node resolution, so the Workers bundler resolves it, not webpack's Node build.
  serverExternalPackages: ['pg', 'pg-cloudflare'],
  transpilePackages: [
    '@multiplayer/server',
    '@multiplayer/domain',
    '@multiplayer/config',
    '@multiplayer/github',
    '@multiplayer/storage',
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
      // CSRF control for Server Actions: Next natively rejects invocations
      // whose Origin does not match the request Host. An empty list means no
      // additional origins are ever accepted (no reverse proxy in front).
      // See the coverage note in lib/origin.ts.
      allowedOrigins: [],
    },
  },
  async headers() {
    return nextSecurityHeaderSources();
  },
  // Chat and polls are gone; their old links (bookmarks, saved notifications) still land somewhere.
  async redirects() {
    return [
      // A project has one front page.
      { source: '/p/:projectSlug', destination: '/projects/:projectSlug', permanent: false },
      ...['channels', 'threads'].map((section) => ({
        source: `/p/:projectSlug/${section}/:id`,
        destination: '/projects/:projectSlug',
        permanent: false,
      })),
      {
        source: '/p/:projectSlug/proposals/:path*',
        destination: '/projects/:projectSlug',
        permanent: false,
      },
      // The roadmap is the project page now.
      { source: '/projects/:projectSlug/roadmap', destination: '/projects/:projectSlug', permanent: false },
      // Quests live under /projects/<slug>/quests. Old links are in notifications and pull requests.
      ...['p', 'projects'].map((root) => ({
        source: `/${root}/:projectSlug/tasks/:path*`,
        destination: '/projects/:projectSlug/quests/:path*',
        permanent: false,
      })),
      // Members and the settings forms moved under /projects too.
      { source: '/p/:projectSlug/members', destination: '/projects/:projectSlug/members', permanent: false },
      { source: '/p/:projectSlug/:page(details|story|images)', destination: '/projects/:projectSlug/settings/:page', permanent: false },
      // The guides are part of the docs.
      { source: '/guide', destination: '/docs', permanent: false },
      { source: '/guide/:section', destination: '/docs/:section', permanent: false },
      // Your own pages moved out of /app. The quests you hold are on your home page.
      { source: '/app', destination: '/me', permanent: false },
      { source: '/app/quests', destination: '/me', permanent: false },
      { source: '/app/inbox', destination: '/me/inbox', permanent: false },
      { source: '/app/settings/profile', destination: '/me/settings', permanent: false },
      { source: '/app/projects/new', destination: '/new', permanent: false },
      { source: '/app/review', destination: '/review', permanent: false },
      // The project list is where its pages are: /projects.
      { source: '/explore', destination: '/projects', permanent: false },
    ];
  },
};

export default nextConfig;
