'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import {
  readAskDraft,
  readAnswerDraft,
  questionUnconfirmed,
  taskQuestionPath,
  type AskState,
  type AnswerState,
  type QuestionReadState,
} from '../../../../../lib/task-question-form';
import {
  runAskQuestion,
  runRecordAnswer,
  readTaskQuestionState,
} from '../../../../../lib/task-question-web';

export async function askQuestionAction(
  slug: string,
  taskId: string,
  _previous: AskState,
  data: FormData,
): Promise<AskState> {
  let result;
  try {
    const user = await currentActor();
    result = await runAskQuestion(await getApp(), user, { slug, taskId }, data);
  } catch {
    return questionUnconfirmed(readAskDraft(data));
  }
  if (result.status !== 'saved') return result;
  // Native persistence has acknowledged the attempt. No read/notice can replace that result.
  const path = taskQuestionPath(slug, taskId);
  revalidatePath(path);
  redirect(
    `${path}?question=${encodeURIComponent(result.questionId)}#q-${encodeURIComponent(result.questionId)}`,
  );
}

export async function recordAnswerAction(
  slug: string,
  taskId: string,
  questionId: string,
  _previous: AnswerState,
  data: FormData,
): Promise<AnswerState> {
  let result;
  try {
    const user = await currentActor();
    result = await runRecordAnswer(
      await getApp(),
      user,
      { slug, taskId },
      questionId,
      process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
      data,
    );
  } catch {
    return questionUnconfirmed(readAnswerDraft(data));
  }
  if (result.status !== 'saved') return result;
  const path = taskQuestionPath(slug, taskId);
  revalidatePath(path);
  redirect(
    `${path}?question=${encodeURIComponent(result.questionId)}#q-${encodeURIComponent(result.questionId)}`,
  );
}

/** In-place read only: never changes the mounted attempt or infers whether it committed. */
export async function readQuestionStateAction(
  slug: string,
  taskId: string,
  questionId: string | null,
  expectedUsername: string,
): Promise<QuestionReadState> {
  try {
    const user = await currentActor();
    return await readTaskQuestionState(
      await getApp(),
      user,
      { slug, taskId },
      questionId,
      expectedUsername,
    );
  } catch {
    return { status: 'failed', message: 'The saved record could not be loaded.' };
  }
}
