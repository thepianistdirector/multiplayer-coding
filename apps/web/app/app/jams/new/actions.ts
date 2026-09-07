'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { JAM_DURATION_MS, jamRejectionMessage, readJamFormValues, validateJamForm, type JamFormState } from '../../../../lib/jam-form';

export async function createJamAction(_previous: JamFormState, formData: FormData): Promise<JamFormState> {
  const user = await requireActor();
  const app = await getApp();
  const values = readJamFormValues(formData);
  const validation = validateJamForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };

  const startsAt = Date.now();
  const created = await app.createJam(user.id, {
      ...validation.input,
      startsAt,
      endsAt: startsAt + JAM_DURATION_MS,
    }).then(
    (jam) => ({ ok: true as const, jam }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    if (isDomainError(created.error)) {
      const rejection = jamRejectionMessage(created.error.code, created.error.message);
      return { status: 'rejected', ...rejection, values };
    }
    throw created.error;
  }

  await saveApp(app);
  revalidatePath('/jams');
  redirect(`/jams/${created.jam.slug}`);
}

