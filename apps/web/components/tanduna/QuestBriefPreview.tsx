import Link from 'next/link';
import type { ReactNode } from 'react';
import { taskCreateBrief, type TaskCreateField, type TaskCreateValues } from '../../lib/task-create-form';
import { Icon } from './Icon';
import styles from './QuestEditor.module.css';

export type QuestBriefField = { field: TaskCreateField; label: string; optional?: boolean };

function Part({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`quest-brief-${id}`}>
      <h3 id={`quest-brief-${id}`}>{label}</h3>
      {children}
    </section>
  );
}

/**
 * What a contributor would receive, read from the form as it stands with submission's own trimming
 * and line splitting. A native disclosure over local values: opening it saves nothing, publishes
 * nothing, calls no server and runs no command. Values are rendered as text, never as markup.
 */
export function QuestBriefPreview({ values, slug, repository, fields }: {
  values: TaskCreateValues;
  slug: string;
  repository: string | null;
  /** The form's own fields, so the preview keeps their order, labels and which ones are optional. */
  fields: readonly QuestBriefField[];
}) {
  const brief = taskCreateBrief(values);
  const edit = (field: string, label: string) => <a href={`#task-create-${field}`}>Edit<span className="sr-only"> {label.toLowerCase()}</span></a>;
  return (
    <details className={styles.brief} data-testid="quest-brief-preview">
      <summary>
        <span><strong>Preview the contributor brief</strong> Read the scope and checks exactly as they will be sent. Nothing is saved.</span>
        <Icon name="chevron-down" />
      </summary>
      {fields.map(({ field, label, optional }) => {
        const value = brief[field];
        return (
          <Part key={field} id={field} label={label}>
            {(typeof value === 'string' ? !value.trim() : !value.length) ? (
              <p className={styles.briefEmpty}>{optional ? 'None entered. Optional: the brief will say “None saved.”' : 'Missing. Required before this quest can be saved.'}</p>
            ) : typeof value === 'string' ? <p className={styles.briefText}>{value}</p>
              : field === 'acceptanceCriteria' ? <ol>{value.map((item, index) => <li key={index}>{item}</li>)}</ol>
                : <ul>{value.map((item, index) => <li key={index}><code>{item}</code></li>)}</ul>}
            {edit(field, label)}
          </Part>
        );
      })}
      <Part id="sizeClass" label="Size budget">
        <p>{brief.budget} changed lines (size {brief.sizeClass}). Going over adds a warning for the reviewer.</p>
        {edit('sizeClass', 'size')}
      </Part>
      <Part id="repository" label="Repository">
        {repository ? <p><code>{repository}</code></p> : (
          <p className={styles.briefEmpty}>
            No repository is connected, so this quest can be saved as a draft but not published. <Link href={`/projects/${slug}/settings`} prefetch={false}>Connect a GitHub repository</Link>
          </p>
        )}
      </Part>
    </details>
  );
}
