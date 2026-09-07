import { createFeedbackIssueClient, FeedbackIssueNotSent } from '@multiplayer/github';
import { FeedbackNotSent, type FeedbackAdapter } from './feedback.js';

/** Deployment-owned configuration only. No visitor OAuth, PAT or connector credentials. */
export function feedbackAdapterFromEnv(
  env: NodeJS.Dict<string> = process.env,
): FeedbackAdapter | undefined {
  const mode = env.FEEDBACK_MODE ?? 'disabled';
  if (mode === 'disabled') return undefined;
  if (mode !== 'live') throw new Error('FEEDBACK_MODE must be disabled or live');
  const read = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Feedback requires ${name}`);
    return value;
  };
  const positive = (name: string): number => {
    const value = read(name);
    if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw new Error(`Invalid ${name}`);
    return Number(value);
  };
  const client = createFeedbackIssueClient({
    appId: read('GITHUB_APP_ID'),
    privateKey: read('GITHUB_APP_PRIVATE_KEY').replaceAll('\\n', '\n'),
    userAgent: read('GITHUB_APP_USER_AGENT'),
    installationId: positive('FEEDBACK_GITHUB_INSTALLATION_ID'),
    repositoryId: positive('FEEDBACK_GITHUB_REPOSITORY_ID'),
    botUserId: positive('FEEDBACK_GITHUB_BOT_USER_ID'),
  });
  return {
    binding: client.binding,
    async create(input) {
      try {
        return await client.create(input);
      } catch (error) {
        if (error instanceof FeedbackIssueNotSent) throw new FeedbackNotSent();
        throw new Error('Feedback delivery is unconfirmed');
      }
    },
    find: (input) => client.find(input),
  };
}
