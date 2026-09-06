/**
 * Pure helpers for creating a project inside an organization.
 *
 * No React and no runtime import from the server package, so the route, the
 * server action, the client form and the Node test environment share one set of
 * rules. The organization is fixed by the route: the form never carries an
 * editable association, and a server action derives the organization from the
 * bound route slug plus fresh actor, organization and membership reads. Anything
 * the form might submit about an organization or a return address is ignored.
 */

/** The organization a creation is bound to. Read from the route on the server, never from the form. */
export interface FixedOrganization {
  id: string;
  slug: string;
}

export function organizationProjectsPath(slug: string): string {
  return `/o/${encodeURIComponent(slug)}/projects`;
}

export function organizationProjectNewPath(slug: string): string {
  return `/o/${encodeURIComponent(slug)}/projects/new`;
}

/**
 * Any actual member of the organization, in any role, may open the New route.
 * The server repeats this check with fresh reads on every submission; the page
 * uses it to decide whether to offer the link and render the form at all.
 */
export function isOrganizationMember(
  members: readonly { userId: string }[],
  userId: string | null,
): boolean {
  if (!userId) return false;
  return members.some((member) => member.userId === userId);
}

/**
 * The profile address for an organization member, from the exact username the
 * accepted public projection carries, or null when it carries none. A display
 * name is never turned into an address, and the viewer's own session username is
 * not used either: a row links only when the projection itself names the profile.
 */
export function memberProfileHref(username: string | null): string | null {
  if (typeof username !== 'string' || username.length === 0) return null;
  return `/u/${encodeURIComponent(username)}`;
}

/**
 * The sessionStorage key of the new-project draft for one actor and one target.
 * The personal key is the established one; an organization draft lives under a
 * key that names the organization id, so drafts for the personal workspace and
 * for different organizations never overlay each other.
 */
export function projectDraftKey(actorId: string, organizationId: string | null): string {
  return organizationId === null
    ? `tanduna:new-project:${actorId}:v1`
    : `tanduna:new-project:${actorId}:org:${organizationId}:v1`;
}

/**
 * Whether a project the server handed back belongs where the creation was
 * bound. A fixed organization needs exactly its id; a personal creation needs no
 * organization. Anything else, including a missing project or a null association
 * for an organization creation, is not a confirmed result.
 */
export function projectAssociationConfirmed(
  project: unknown,
  organization: FixedOrganization | null,
): boolean {
  if (typeof project !== 'object' || project === null) return false;
  const association = (project as { organizationId?: unknown }).organizationId;
  if (organization === null) return association === null || association === undefined;
  return typeof association === 'string' && association === organization.id;
}

/** Shown when the server answered with a project outside the bound organization. */
export const ASSOCIATION_UNCONFIRMED_MESSAGE =
  'The server answered with a project outside this organization, so the result is not confirmed. Check the projects and reload choices before retrying.';

/** Shown when the session ended or the organization refused this actor during a submission. */
export const ORGANIZATION_ACCESS_MESSAGE =
  'Sign in as a member of this organization to create the project. Your entries are kept.';

/** Shown when the organization submission got no confirmed result at all. */
export const ORGANIZATION_UNCONFIRMED_MESSAGE =
  'The request did not receive a confirmed result. Check the organization projects and reload repository choices before retrying; your entries are kept.';

/** Domain codes that mean this actor may not create here: reported as a retained-form denial, never a redirect. */
export const ORGANIZATION_DENIED_CODES: ReadonlySet<string> = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'PRIVATE_PROJECT',
]);
