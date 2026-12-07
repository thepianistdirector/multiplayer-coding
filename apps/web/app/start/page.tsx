import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { StartCampaign } from '../../components/tanduna/StartCampaign';
import { currentActor } from '../../lib/actor';

export const metadata: Metadata = {
  title: 'Publish your roadmap · Tanduna',
  description: 'Publish the plan for your open-source project. People back it with their coding agents and their votes. You keep the merge button.',
};

export default async function StartPage() {
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return <StartCampaign viewer={viewer} />;
}
