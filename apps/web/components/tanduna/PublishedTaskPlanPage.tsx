import type { PublishedTaskPlanTaskPage } from '@multiplayer/server';
import {
  publishedPlanPageLinks,
  publishedTaskPlanPageDisplay,
  type RoadmapListedPlanCursor,
} from '../../lib/published-task-plan-page';
import { PublishedTaskPlanPageView } from './PublishedTaskPlanPageView';

/** Where this plan's task-page links go: the roadmap address and the other listed plans' accepted cursors. */
export interface PublishedTaskPlanNavigation {
  base: string;
  headerCursor: string | null;
  plans: readonly RoadmapListedPlanCursor[];
  /** The route already reset this plan's cursor before reading, so `First` is offered. */
  reset: boolean;
}

/**
 * One page of one published plan, from the bounded task-page read.
 *
 * Server-side wrapper. It projects the backend page into the display-only DTO
 * before the client boundary, so the Flight payload carries the page's task,
 * wave, reference, hash and review text and nothing else: no publication,
 * project or proposal ids, dates, revision ids or provider evidence. The whole
 * synchronous plan subtree renders inside `PublishedTaskPlanPageView`, the same
 * hydration mitigation the full `TaskPublicationPlan` wrapper keeps.
 */
export function PublishedTaskPlanPage({
  page,
  optionLabel,
  projectSlug,
  navigation,
}: {
  page: PublishedTaskPlanTaskPage;
  optionLabel: string;
  projectSlug?: string;
  navigation: PublishedTaskPlanNavigation;
}) {
  const plan = publishedTaskPlanPageDisplay(page);
  const links = publishedPlanPageLinks({
    base: navigation.base,
    headerCursor: navigation.headerCursor,
    plans: navigation.plans,
    publicationId: page.plan.id,
    display: plan,
    reset: navigation.reset || plan.page.reset,
  });
  return (
    <PublishedTaskPlanPageView
      plan={plan}
      optionLabel={optionLabel}
      nextHref={links.nextHref}
      firstHref={links.firstHref}
      {...(projectSlug === undefined ? {} : { projectSlug })}
    />
  );
}
