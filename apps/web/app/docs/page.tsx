import type { Metadata } from 'next';
import { DocsBrowser } from '../../components/tanduna/DocsBrowser';
import { SiteFrame, type Viewer } from '../../components/tanduna/Frame';
import { currentActor } from '../../lib/actor';

export const metadata: Metadata = {
  title: 'Documentation · Tanduna',
  description: 'Start a public project, contribute with your coding agent, understand voting and connect through MCP. Guides and plain Markdown references.',
  alternates: { canonical: '/docs', types: { 'text/plain': '/llms-full.txt' } },
};

export default async function DocsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [{ q }, user] = await Promise.all([searchParams, currentActor()]);
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const query = typeof q === 'string' ? q : '';
  return <SiteFrame viewer={viewer}><DocsBrowser query={query} /></SiteFrame>;
}
