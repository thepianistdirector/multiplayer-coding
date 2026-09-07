import { randomUUID } from 'node:crypto';
import { withService, type Pool } from './client.js';
import {
  CONTACT_CLAIM_MS,
  CONTACT_RETRY_WINDOW_MS,
  ContactEmailError,
  type ContactEmailJob,
  type ContactEmailStore,
} from '../contact-email.js';

export const CONTACT_EMAIL_TOPIC = 'contact_email';
/** Service pool only. Existing outbox grants deny app_user; no provider work runs in these transactions. */
export function createPgContactEmailStore(servicePool: Pool): ContactEmailStore {
  const transaction = <T>(fn: Parameters<typeof withService<T>>[2]) =>
    withService(servicePool, 'contact_email', fn);
  return {
    claim(event, destination, at) {
      return transaction(async (tx) => {
        const id = `contact_email:${event.emailId}`;
        const initial: ContactEmailJob = {
          version: 1,
          id,
          event: { ...event },
          destination,
          status: 'queued',
          claimId: '',
          claimedUntil: 0,
          message: null,
          sendStartedAt: null,
          providerId: null,
        };
        await tx.query(
          'INSERT INTO outbox(id,type,payload,created_at,attempts) VALUES($1,$2,$3::jsonb,$4,0) ON CONFLICT(id) DO NOTHING',
          [id, CONTACT_EMAIL_TOPIC, JSON.stringify(initial), at],
        );
        const result = await tx.query(
          'SELECT type,payload,processed_at,dead_lettered_at FROM outbox WHERE id=$1 FOR UPDATE',
          [id],
        );
        const row = result.rows[0];
        const job = row.payload as ContactEmailJob;
        if (
          row.type !== CONTACT_EMAIL_TOPIC ||
          job.version !== 1 ||
          job.id !== id ||
          job.event.emailId !== event.emailId ||
          job.destination !== destination
        )
          throw new ContactEmailError('binding');
        if (job.status === 'sent' || job.status === 'blocked') return job;
        if (row.processed_at !== null || row.dead_lettered_at !== null)
          throw new ContactEmailError('binding');
        if (job.status === 'processing' && job.claimedUntil > at) return null;
        if (job.sendStartedAt !== null && at - job.sendStartedAt >= CONTACT_RETRY_WINDOW_MS) {
          job.status = 'blocked';
          await tx.query(
            'UPDATE outbox SET payload=$2::jsonb,dead_lettered_at=$3,last_error=$4 WHERE id=$1',
            [id, JSON.stringify(job), at, 'reconcile'],
          );
          return job;
        }
        job.status = 'processing';
        job.claimId = randomUUID();
        job.claimedUntil = at + CONTACT_CLAIM_MS;
        await tx.query('UPDATE outbox SET payload=$2::jsonb,attempts=attempts+1 WHERE id=$1', [
          id,
          JSON.stringify(job),
        ]);
        return job;
      });
    },
    prepare(job, message, at) {
      return transaction(async (tx) => {
        const result = await tx.query(
          'SELECT payload FROM outbox WHERE id=$1 AND type=$2 FOR UPDATE',
          [job.id, CONTACT_EMAIL_TOPIC],
        );
        const current = result.rows[0]?.payload as ContactEmailJob | undefined;
        if (
          !current ||
          current.status !== 'processing' ||
          current.claimId !== job.claimId ||
          current.claimedUntil <= at
        )
          throw new ContactEmailError('busy');
        // Save the exact provider request BEFORE its first possible send. Retries cannot change it.
        if (current.message === null) {
          current.message = message;
          current.sendStartedAt = at;
        }
        await tx.query('UPDATE outbox SET payload=$2::jsonb WHERE id=$1', [
          job.id,
          JSON.stringify(current),
        ]);
        return current;
      });
    },
    sent(job, providerId, at) {
      return transaction(async (tx) => {
        const result = await tx.query(
          `UPDATE outbox SET payload=jsonb_set(jsonb_set(payload,'{status}','"sent"'::jsonb),'{providerId}',to_jsonb($4::text)),processed_at=$5,last_error=NULL
          WHERE id=$1 AND type=$2 AND payload->>'status'='processing' AND payload->>'claimId'=$3`,
          [job.id, CONTACT_EMAIL_TOPIC, job.claimId, providerId, at],
        );
        if (result.rowCount !== 1) throw new ContactEmailError('busy');
      });
    },
    retry(job, reason) {
      return transaction(async (tx) => {
        await tx.query(
          `UPDATE outbox SET payload=jsonb_set(payload,'{status}','"queued"'::jsonb),last_error=$4
          WHERE id=$1 AND type=$2 AND payload->>'status'='processing' AND payload->>'claimId'=$3`,
          [
            job.id,
            CONTACT_EMAIL_TOPIC,
            job.claimId,
            ['invalid', 'binding', 'limit', 'reconcile', 'busy'].includes(reason)
              ? reason
              : 'provider',
          ],
        );
      });
    },
  };
}
