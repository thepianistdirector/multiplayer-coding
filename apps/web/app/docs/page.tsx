import type { Metadata } from 'next';
import { DocsBrowser } from '../../components/tanduna/DocsBrowser';
import { SiteFrame, type Viewer } from '../../components/tanduna/Frame';
import { currentActor } from '../../lib/actor';
import { navigationViewer } from '../../lib/navigation-viewer';

export const metadata: Metadata = {
  title: 'Documentation · Tanduna',
  description: 'Start a public project, contribute with your coding agent, post quests and connect through MCP. Guides and plain Markdown references.',
  alternates: { canonical: '/docs', types: { 'text/plain': '/llms-full.txt' } },
};

export default async function DocsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [{ q }, user] = await Promise.all([searchParams, currentActor()]);
  const viewer: Viewer = await navigationViewer(user);
  const query = typeof q === 'string' ? q : '';
  return <SiteFrame viewer={viewer}><DocsBrowser query={query} /></SiteFrame>;
}
