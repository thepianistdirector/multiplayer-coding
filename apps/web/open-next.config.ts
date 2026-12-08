// OpenNext adapter for Cloudflare Workers. The site has no ISR; the two force-static routes
// (llms.txt, llms-full.txt) are served from the build's static assets.
import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
