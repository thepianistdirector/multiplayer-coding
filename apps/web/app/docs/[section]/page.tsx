import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Viewer } from '../../../components/tanduna/Frame';
import { findGuideSection } from '../../../components/tanduna/GuideContent';
import { GuideFrame } from '../../../components/tanduna/GuideLayout';
import { GuideSection } from '../../../components/tanduna/GuideSection';
import { currentActor } from '../../../lib/actor';
import { navigationViewer } from '../../../lib/navigation-viewer';

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }): Promise<Metadata> {
  const { section: slug } = await params;
  const section = findGuideSection(slug);
  if (!section) return { title: 'Docs · Tanduna' };
  return { title: `${section.title} · Tanduna docs`, description: section.short };
}

export default async function GuideSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section: slug } = await params;
  const section = findGuideSection(slug);
  if (!section) notFound();
  const user = await currentActor();
  const viewer: Viewer = await navigationViewer(user);
  return (
    <GuideFrame viewer={viewer}>
      <GuideSection section={section} signedIn={user !== null && user.usernameClaimedAt != null} />
    </GuideFrame>
  );
}
