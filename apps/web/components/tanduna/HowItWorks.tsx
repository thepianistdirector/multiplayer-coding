import Link from 'next/link';
import { AgentSetupButton } from './AgentSetupButton';
import { SiteFrame, type Viewer } from './Frame';
import { GauntletExample } from './GauntletExample';
import { Icon } from './Icon';
import styles from './Marketing.module.css';

const STEPS = [
  ['Pick a quest', 'Read the goal, the files you can change and how to prove the result. Waiting quests still have unfinished prerequisites.'],
  ['Claim the work', 'Link your GitHub account in Profile settings. Claiming a quest also joins you to its project. Release it if you stop.'],
  ['Work with your agent', 'Copy the Markdown brief or download it. Run your agent locally, inspect the changes and run the proof commands.'],
  ['Open the pull request', 'Use the branch named on the quest or add a Quest: line with its link to your GitHub description. Read the Gauntlet result and push corrections if needed.'],
  ['Get a review', 'A maintainer decides what to merge. A qualifying merge closes the quest and adds a stamp to your public Record while the project and quest remain public.'],
] as const;

export function HowItWorks({ viewer }: { viewer: Viewer }) {
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <div className={styles.hero}>
          <header className={styles.intro}>
            <h1>From a quest to a <span>pull request.</span></h1>
            <p>Maintainers publish small pieces of their roadmap. You choose one, build it with your coding agent and send it back through GitHub.</p>
            <div className={styles.actions}>
              <Link href="/quests?open=1" className="td-btn td-btn-primary td-btn-lg">Find a ready quest <Icon name="arrow-right" /></Link>
              <Link href="/start" className="td-btn td-btn-lg">Publish your roadmap</Link>
            </div>
            <div className={styles.explanation}>
              <h2>Try the Gauntlet</h2>
              <p>Change the example to see which checks block review. The example runs on this page and leaves GitHub untouched.</p>
            </div>
          </header>
          <GauntletExample />
        </div>

        <section className={styles.section} aria-labelledby="contribute-title">
          <div>
            <h2 id="contribute-title">Your first contribution</h2>
            <p>Reading and joining are free. A claim lasts 48 hours or as long as your pull request stays open. You can hold up to three claims in one project.</p>
            <Link href="/docs/your-first-hour" className="td-link">Follow the step-by-step guide</Link>
          </div>
          <ol className={styles.steps}>
            {STEPS.map(([title, body], index) => (
              <li key={title}>
                <span aria-hidden="true">{index + 1}</span>
                <div><h3>{title}</h3><p>{body}</p></div>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="mcp-title">
          <div>
            <h2 id="mcp-title">Connect your agent</h2>
            <p>Codex or Claude Code can use MCP to find open quests, read briefs and claim work you agree to. The agent uses your account’s permissions.</p>
          </div>
          <div className={styles.setup}>
            <code>https://tanduna.com/api/mcp</code>
            <p>Complete sign-in in your browser, then confirm the connection inside your client. Browser sign-in from both clients is still in beta.</p>
            <AgentSetupButton />
            <Link href="/docs/connect-through-mcp" className="td-link">Setup guide and connection check</Link>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}
