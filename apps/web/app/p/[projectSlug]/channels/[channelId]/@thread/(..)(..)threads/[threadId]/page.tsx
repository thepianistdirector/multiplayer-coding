import ThreadPage, { type ThreadPageProps } from '../../../../../threads/[threadId]/page';
import { ThreadDialog } from '../../../../../../../../components/tanduna/ThreadDialog';

export default async function InterceptedThread(props: ThreadPageProps) {
  const { threadId } = await props.params;
  return <ThreadDialog threadId={threadId}>{await ThreadPage(props)}</ThreadDialog>;
}
