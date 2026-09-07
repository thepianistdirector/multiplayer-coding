import type { Metadata } from 'next';
import type { Viewer } from '../../components/tanduna/Frame';
import { Pricing } from '../../components/tanduna/Pricing';
import { currentActor } from '../../lib/actor';

export const metadata: Metadata = {
  title: 'Pricing · Tanduna',
  description: 'Free during beta: unlimited public and private projects for everyone. Always free to support. Creator plans for publishing campaigns after beta.',
};

export default async function PricingPage() {
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return <Pricing viewer={viewer} />;
}
