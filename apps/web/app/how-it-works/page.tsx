import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { HowItWorks } from '../../components/tanduna/HowItWorks';
import { currentActor } from '../../lib/actor';

export const metadata: Metadata = {
  title: 'How it works · Tanduna',
  description: 'How Tanduna works: maintainers publish quests from their roadmap, contributors build them with their own coding agents, members vote on what comes next, and maintainers review every pull request.',
};

export default async function HowItWorksPage() {
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return <HowItWorks viewer={viewer} />;
}
