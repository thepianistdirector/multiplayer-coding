'use client';

import type { ComponentProps } from 'react';
import { SiteFrame, type Viewer } from './Frame';
import { DiscoveryCampaigns } from './DiscoveryCampaigns';

type Props = Omit<ComponentProps<typeof DiscoveryCampaigns>, 'viewer' | 'ordered' | 'now'> & {
  viewer: Viewer;
  now: number;
};

/** Hydrate the frame and catalogue together so a later chunk cannot replace an active search. */
export function ProjectCatalogue({ viewer, ...results }: Props) {
  return (
    <SiteFrame viewer={viewer}>
      <DiscoveryCampaigns {...results} viewer={viewer !== null} ordered />
    </SiteFrame>
  );
}
