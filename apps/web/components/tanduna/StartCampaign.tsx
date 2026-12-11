import Link from 'next/link';
import { authReturnEntry } from '../../lib/auth-return';
import { CopyTextButton } from './CopyTextButton';
import { SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import styles from './Marketing.module.css';

const EXAMPLE = [
  ['Goal', 'Export a WebM file that plays with the same audio mix as the editor.'],
  ['Allowed files', 'src/export/**, tests/export/**'],
  ['Acceptance criteria', 'The export includes the full timeline. Muted tracks stay silent.'],
  ['Proof command', 'pnpm test export'],
] as const;

const TEMPLATE = [
  '## Goal', 'What should change for the user?',
  '## Work instructions', 'Where should a contributor start?',
  '## Acceptance criteria', '- List one observable result per line.',
  '## Allowed files', 'List the paths the change can touch.',
  '## Excluded files', 'List any paths that must stay unchanged.',
  '## Proof commands', 'List the checks a contributor should run.',
].join('\n\n');

const NEEDS = [
  ['A public GitHub repository', 'Choose one you own or administer. Authorize Tanduna and install the GitHub App for the repository.'],
  ['An open-source license', 'Include the license in the repository and declare it on the project page.'],
  ['A first quest', 'Choose a change small enough to review in one pull request. State the result, the file limits and the checks you expect.'],
] as const;

export function StartCampaign({ viewer }: { viewer: Viewer }) {
  const start = viewer ? '/new' : authReturnEntry('/auth/sign-up', '/new');
  const action = viewer ? 'New project' : 'Create account';
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <div className={styles.hero}>
          <header className={styles.intro}>
            <h1>Turn your roadmap <span>into quests.</span></h1>
            <p>Give contributors a clear goal, a set of files and a way to prove their work. You review each change on GitHub and decide what to merge.</p>
            <div className={styles.actions}>
              <Link href={start} className="td-btn td-btn-primary td-btn-lg">{action} <Icon name="arrow-right" /></Link>
              <Link href="/docs/start-a-project" className="td-btn td-btn-lg">Step-by-step guide</Link>
            </div>
            <div className={styles.explanation}>
              <h2>Already using GitHub issues?</h2>
              <p>From New quest, choose Start from an issue. Tanduna brings in the title, description and link. Add the goal, acceptance criteria and scope before publishing.</p>
            </div>
          </header>

          <section className={styles.paper} aria-label="Example quest">
            <div className={styles.paperHead}><span>Example quest</span><span>Size M</span></div>
            <h2>Export the timeline to WebM</h2>
            <dl className={styles.contract}>
              {EXAMPLE.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{key === 'Allowed files' || key === 'Proof command' ? <code>{value}</code> : value}</dd>
                </div>
              ))}
            </dl>
            <CopyTextButton text={TEMPLATE} label="Copy issue template" success="Copied. Paste into a GitHub issue" className="td-btn" />
          </section>
        </div>

        <section className={styles.section} aria-labelledby="needs-title">
          <div>
            <h2 id="needs-title">What you’ll need</h2>
            <p>Set up the public project, then post the first piece of work. Save a draft if the brief needs another pass.</p>
          </div>
          <ol className={styles.steps}>
            {NEEDS.map(([title, body], index) => (
              <li key={title}>
                <span aria-hidden="true">{index + 1}</span>
                <div><h3>{title}</h3><p>{body}</p></div>
              </li>
            ))}
          </ol>
        </section>
        <section className={styles.section} aria-labelledby="get-title">
          <div>
            <h2 id="get-title">Review on GitHub</h2>
            <p>The Gauntlet checks a linked pull request against its quest. Contributors can fix problems before you spend time reading the diff.</p>
            <Link href="/how-it-works" className="td-link">Try the five checks</Link>
          </div>
          <div className={styles.setup}>
            <h3>Free during beta</h3>
            <p>Create unlimited public and private projects for free. Public projects created during beta stay free after it.</p>
            <Link href={start} className="td-btn td-btn-primary">{action}</Link>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}
