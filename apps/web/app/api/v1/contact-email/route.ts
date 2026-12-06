import {
  contactEmailConfigFromEnv,
  ContactEmailError,
  type ContactEmailService,
} from '@multiplayer/server';
import { getApp } from '../../../../lib/app-instance';
import { createContactEmailHandler } from '../../../../lib/contact-email-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Root integration installs the trusted service on AppContract; unconfigured/unwired runtimes stay disabled. */
export const POST = createContactEmailHandler({
  config: () => contactEmailConfigFromEnv(process.env),
  async getService() {
    const app = await getApp();
    const service = 'contactEmail' in app ? app.contactEmail : null;
    if (
      !service ||
      typeof service !== 'object' ||
      !('acceptVerified' in service) ||
      typeof service.acceptVerified !== 'function'
    )
      throw new ContactEmailError('disabled');
    return service as ContactEmailService;
  },
});
