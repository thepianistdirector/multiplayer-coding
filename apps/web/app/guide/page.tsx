import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { GuideIndex } from '../../components/tanduna/GuideIndex';
import { GuideFrame } from '../../components/tanduna/GuideLayout';
import { currentActor } from '../../lib/actor';

export const metadata: Metadata = {
  title: 'Guide · Tanduna',
  description:
    'How Tanduna works: support an open-source project, start one, work with your own coding agent, how voting works, and connecting through MCP.',
};

export default async function GuidePage() {
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return (
    <GuideFrame viewer={viewer}>
      <GuideIndex signedIn={Boolean(user)} />
    </GuideFrame>
  );
}
