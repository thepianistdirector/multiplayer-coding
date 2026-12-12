import { Suspense } from 'react';
import { connection } from 'next/server';
import type { Viewer } from '../components/tanduna/Frame';
import {
  LandingFacts,
  LandingProjects,
  LandingProjectsLoading,
  LandingQuest,
  LandingQuestLoading,
} from '../components/tanduna/LandingLive';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { currentActor } from '../lib/actor';
import { navigationViewer } from '../lib/navigation-viewer';
import { getApp } from '../lib/app-instance';
import { loadLandingData, type LandingData } from '../lib/landing';

async function viewerOrNull(): Promise<Viewer> {
  try {
    const user = await currentActor();
    return await navigationViewer(user);
  } catch {
    return null;
  }
}

/** Null when live data cannot be read (for example, the database refuses connections). */
async function readLanding(): Promise<LandingData | null> {
  try {
    return await loadLandingData(await getApp());
  } catch (error) {
    console.error('Landing rendered without live data', error);
    return null;
  }
}

/**
 * The page goes out at once and its live parts stream in, so a slow database never leaves a
 * visitor looking at a blank tab.
 */
export default async function LandingPage() {
  // Request-time rendering, outside the catches: the offline state must never be prerendered
  // at build time, and the catches must not swallow the dynamic-rendering signal.
  await connection();
  const viewer = await viewerOrNull();
  const data = readLanding();
  return (
    <LandingPresentation
      viewer={viewer}
      quest={
        <Suspense fallback={<LandingQuestLoading />}>
          <LandingQuest data={data} />
        </Suspense>
      }
      facts={
        <Suspense fallback={null}>
          <LandingFacts data={data} />
        </Suspense>
      }
      projects={
        <Suspense fallback={<LandingProjectsLoading />}>
          <LandingProjects data={data} signedIn={viewer !== null} />
        </Suspense>
      }
    />
  );
}
