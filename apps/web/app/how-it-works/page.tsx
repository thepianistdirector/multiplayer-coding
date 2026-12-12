import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { HowItWorks } from '../../components/tanduna/HowItWorks';
import { currentActor } from '../../lib/actor';
import { navigationViewer } from '../../lib/navigation-viewer';

export const metadata: Metadata = {
  title: 'How it works · Tanduna',
  description: 'How Tanduna works: maintainers publish quests from their roadmap, contributors build them with their own coding agents, and maintainers review every pull request.',
};

export default async function HowItWorksPage() {
  const user = await currentActor();
  const viewer: Viewer = await navigationViewer(user);
  return <HowItWorks viewer={viewer} />;
}
