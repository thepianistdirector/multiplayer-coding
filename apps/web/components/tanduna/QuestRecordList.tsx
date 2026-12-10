import Link from 'next/link';
import type { AppContract } from '@multiplayer/server';
import { formatDate, plural } from './labels';
import styles from './QuestRecord.module.css';

type QuestRecord = Awaited<ReturnType<AppContract['getPublicQuestRecords']>>[number];

/** `public_quest_records` returns at most this many rows, so past it the totals are unknown. */
const RECORD_LIMIT = 50;

/** One quest can have several merged pull requests, so quests are counted, not rows. */
export function recordSummary(records: QuestRecord[]): string | null {
  if (records.length === 0 || records.length >= RECORD_LIMIT) return null;
  const quests = new Set(records.map((record) => record.taskId)).size;
  const projects = new Set(records.map((record) => record.projectSlug)).size;
  return `${plural(quests, 'quest')} merged in ${plural(projects, 'project')}`;
}

export function QuestRecordList({ records }: { records: QuestRecord[] }) {
  return (
    <ul className={styles.entries}>
      {records.map((record) => (
        <li key={record.htmlUrl} className={styles.entry}>
          <div>
            <Link href={`/projects/${encodeURIComponent(record.projectSlug)}/quests/${encodeURIComponent(record.taskId)}`} className="td-row-title">
              {record.questTitle}
            </Link>
            <p>
              {record.projectName} · {formatDate(record.mergedAt)}
            </p>
            <a href={record.htmlUrl} rel="nofollow noreferrer" className="td-link font-mono text-[12.5px]">
              Gauntlet passed · PR #{record.pullNumber}
              <span className="sr-only"> (pull request on GitHub)</span>
            </a>
          </div>
          <span className={styles.stamp} data-stamp="merged">
            Merged
          </span>
        </li>
      ))}
    </ul>
  );
}
