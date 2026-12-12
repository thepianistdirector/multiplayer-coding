import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { StartCampaign } from '../../components/tanduna/StartCampaign';
import { currentActor } from '../../lib/actor';
import { navigationViewer } from '../../lib/navigation-viewer';

export const metadata: Metadata = {
  title: 'Publish your roadmap · Tanduna',
  description: 'Post quests for your open-source project. People take them with their own coding agents. You keep the merge button.',
};

export default async function StartPage() {
  const user = await currentActor();
  const viewer: Viewer = await navigationViewer(user);
  return <StartCampaign viewer={viewer} />;
}
