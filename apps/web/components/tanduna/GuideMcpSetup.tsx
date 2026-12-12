import { MCP_VERIFICATION, MCP_ENDPOINT, MCP_HOSTED_STEPS, MCP_PLUGINS_URL, MCP_READ_CHECK, MCP_CODEX_COMMANDS, MCP_CLAUDE_COMMANDS, MCP_CHECK_COMMAND, MCP_CONNECTION_CHECK, MCP_CLIENT_SESSIONS, MCP_TASK_DISCOVERY, MCP_PLAN_STEPS, MCP_WRITE_RECOVERY, MCP_RECOVERY } from '../../lib/mcp-guide-content';
import { CopyTextButton } from './CopyTextButton';
import { AgentSetupButton } from './AgentSetupButton';
import { TANDUNA_MCP_TOOLS } from '../../lib/mcp-tools';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/** Setup copy shared with the generated agent reference; tools use the endpoint registry. */
export { MCP_ENDPOINT };

const TOOL_GROUPS = [...new Set(TANDUNA_MCP_TOOLS.map((tool) => tool.name.split('.')[1]!))].map((area) => ({
  area,
  tools: TANDUNA_MCP_TOOLS.filter((tool) => tool.name.split('.')[1] === area),
}));

const NOT_EXPOSED = ['billing', 'GitHub management', 'admin'];

const TOOL_COUNT = TANDUNA_MCP_TOOLS.length;

export function GuideMcpSetup({ signedIn = false }: { signedIn?: boolean } = {}) {
  return (
    <section className={styles.section} aria-labelledby="steps-title">
      <div className={styles.sectionHeadRow}>
        <h2 id="steps-title" className={styles.sectionTitle}>Connect your agent</h2>
        <Tag tone="accent">Beta</Tag>
      </div>
      <p className={styles.sectionLede}>
        {signedIn ? 'You are signed in on this website. Your agent needs its own connection.' : (
          <><a className="td-link" href="/auth/sign-in">Sign in</a> or <a className="td-link" href="/auth/sign-up">create your account</a> and choose a username first.</>
        )}{' '}
        Use the same account when you approve access. {MCP_VERIFICATION}
      </p>

      <fieldset className={styles.clients} id="mcp-setup-title">
        <legend>Where are you working?</legend>
        <div className={styles.choices}>
          <label><input type="radio" name="mcp-client" value="cloud" defaultChecked />Codex Cloud</label>
          <label><input type="radio" name="mcp-client" value="codex" />Codex CLI</label>
          <label><input type="radio" name="mcp-client" value="claude" />Claude Code</label>
        </div>

        <div className={styles.endpoint}>
          <div><b>Server URL</b><code>{MCP_ENDPOINT}</code></div>
          <CopyTextButton text={MCP_ENDPOINT} label="Copy server URL" />
        </div>
        <div data-client="cloud" className={styles.client}>
          <h3>ChatGPT and Codex Cloud</h3>
          <ol>{MCP_HOSTED_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
          <a className="td-link" href={MCP_PLUGINS_URL} target="_blank" rel="noopener noreferrer">
            Open ChatGPT Plugins <Icon name="external" size={14} />
          </a>
        </div>
        <div data-client="codex" className={styles.client}>
          <h3>Codex CLI</h3>
          <p>Run <code>codex mcp get tanduna</code> first. Reuse the entry if it already points here.
            Adding a server with the same name replaces it. Use another name in both commands to keep the old one.</p>
          <pre className={styles.commands} tabIndex={0} aria-label="Codex setup"><code>{MCP_CODEX_COMMANDS.join('\n')}</code></pre>
          <CopyTextButton text={MCP_CODEX_COMMANDS.slice(1).join('\n')} label="Copy Codex commands" />
          <p>Use a terminal on the same computer as your browser. Finish sign-in there, then return to Codex.</p>
        </div>
        <div data-client="claude" className={styles.client}>
          <h3>Claude Code</h3>
          <p>Open <code>/mcp</code> and check for Tanduna. If it is missing, add it in a terminal on the same computer as your browser.</p>
          <pre className={styles.commands} tabIndex={0} aria-label="Claude Code setup"><code>{MCP_CLAUDE_COMMANDS.join('\n')}</code></pre>
          <CopyTextButton text={MCP_CLAUDE_COMMANDS.slice(1).join('\n')} label="Copy Claude Code command" />
          <p>In Claude Code, open <code>/mcp</code>, select tanduna and choose Authenticate. Finish sign-in in your browser.</p>
        </div>
      </fieldset>

      <section className={styles.readCheck} aria-labelledby="check-connection">
        <h2 id="check-connection" className={styles.sectionTitle}>Check the connection</h2>
        <p className={styles.sectionLede}>{MCP_CONNECTION_CHECK}</p>
        <blockquote>{MCP_READ_CHECK}</blockquote>
        <CopyTextButton className="td-btn td-btn-primary" text={MCP_READ_CHECK} label="Copy read-only check" success="Copied. Paste into your chat" />
      </section>

      <h2 id="connection-recovery" className={styles.sectionTitle}>Troubleshooting</h2>
      <div className={styles.recovery}>
        {MCP_RECOVERY.map(({ problem, action }) => (
          <details key={problem}>
            <summary>{problem}<Icon name="chevron-down" /></summary>
            <p>{action}</p>
          </details>
        ))}
      </div>
      <h3 className={styles.subTitle}>Check or disconnect a client</h3>
      <p className={styles.sectionLede}>{MCP_CLIENT_SESSIONS}</p>
      <pre className={styles.commands} tabIndex={0} aria-label="List local connections"><code>{MCP_CHECK_COMMAND}</code></pre>
      <h3 className={styles.subTitle}>Find work</h3>
      <p className={styles.sectionLede}>{MCP_TASK_DISCOVERY}</p>
      <p className={styles.sectionLede}>For help getting started, copy the longer setup brief. It covers claims, project edits and when to ask before a change.</p>
      <AgentSetupButton />
      <h3 className={styles.subTitle}>Plan waves and prerequisites</h3>
      <ol className={styles.steps}>
        {MCP_PLAN_STEPS.map(({ title, body }, i) => (
          <li key={title} className={styles.step}>
            <span className={styles.stepNumber} aria-hidden="true">{i + 1}</span>
            <div className={styles.stepBody}>
              <h4 className={styles.stepTitle}>{title}</h4>
              <p className={styles.stepText}>{body}</p>
            </div>
          </li>
        ))}
      </ol>
      <h3 className={styles.subTitle}>Recover an uncertain change</h3>
      <p className={styles.sectionLede}>{MCP_WRITE_RECOVERY}</p>
      <h3 className={styles.subTitle}>What the tools cover</h3>
      <p className={styles.sectionLede}>
        {TOOL_COUNT} scoped tools, each running with your own permissions. Not the whole platform: {NOT_EXPOSED.join(', ')}{' '}
        are not exposed.
      </p>
      <dl className={styles.tools}>
        {TOOL_GROUPS.map(({ area, tools }) => (
          <div key={area} className={styles.toolGroup}>
            <dt>{area[0]!.toUpperCase() + area.slice(1).replaceAll('_', ' ')}</dt>
            <dd>
              <ul className={styles.toolList}>
                {tools.map((tool) => (
                  <li key={tool.name}>
                    <code>{tool.name}</code>
                    <span className={styles.setupDetail}>{tool.title}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>

      <div className={styles.callout}>
        <Icon name="info" size={14} />
        <p>
          Tanduna will never ask you to paste browser cookies, session tokens copied from another site, or your
          provider’s API keys. You sign in on Tanduna’s own page in your browser. Your agent never needs your provider account credentials.
        </p>
      </div>
    </section>
  );
}
