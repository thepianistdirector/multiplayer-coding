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
    '@multiplayer/realtime',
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
  // Chat is gone; its old links (bookmarks, saved notifications) land on the project.
  async redirects() {
    return ['channels', 'threads'].map((section) => ({
      source: `/p/:projectSlug/${section}/:id`,
      destination: '/p/:projectSlug',
      permanent: false,
    }));
  },
};

export default nextConfig;
