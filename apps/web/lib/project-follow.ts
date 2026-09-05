import type { AppContract } from '@multiplayer/server';
import { isFrameworkControlError } from './conversation-form';

export type ProjectFollowState = {
  status: 'idle' | 'saved' | 'error';
  following: boolean;
  message?: string;
};
export type ProjectFollowAction = (
  state: ProjectFollowState,
  formData: FormData,
) => Promise<ProjectFollowState>;

export const FOLLOW_FAILURE = 'The server did not confirm the change. Check the saved project or retry.';

export async function saveProjectFollow(
  previous: ProjectFollowState,
  formData: FormData,
  dependencies: {
    actorId(): Promise<string>;
    app(): Promise<AppContract>;
    persist(app: AppContract): Promise<void>;
    revalidate(slug: string): void;
  },
): Promise<ProjectFollowState> {
  try {
    const slug = formData.get('slug');
    const intent = formData.get('intent');
    if (typeof slug !== 'string' || !slug || (intent !== 'follow' && intent !== 'unfollow')) {
      return { ...previous, status: 'error', message: 'Choose Follow or Unfollow and try again.' };
    }
    const userId = await dependencies.actorId();
    const app = await dependencies.app();
    const project = await app.getPublicProject(slug, userId);
    if (project.visibility !== 'PUBLIC') {
      return { ...previous, status: 'error', message: 'Following is available on public projects.' };
    }
    if (intent === 'follow') await app.followProject(userId, project.id);
    else await app.unfollowProject(userId, project.id);
    await dependencies.persist(app);
    const following = await app.isFollowingProject(userId, project.id);
    dependencies.revalidate(project.slug);
    return { status: 'saved', following };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    return { ...previous, status: 'error', message: FOLLOW_FAILURE };
  }
}
