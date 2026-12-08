import { MCP_CONNECT_COMMANDS, MCP_CHECK_COMMAND, MCP_CONNECTION_CHECK, MCP_CLIENT_SESSIONS, MCP_TASK_DISCOVERY, MCP_NEEDS_GUIDANCE, MCP_WRITE_RECOVERY, MCP_RECOVERY } from '../../lib/mcp-guide-content';
import { AgentSetupButton } from './AgentSetupButton';
import { TANDUNA_MCP_TOOLS } from '../../lib/mcp-tools';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/** Setup copy shared with the generated agent reference; tools use the endpoint registry. */
export const MCP_ENDPOINT = 'https://tanduna.com/api/mcp';



const TOOL_GROUPS = [...new Set(TANDUNA_MCP_TOOLS.map((tool) => tool.name.split('.')[1]!))].map((area) => ({
  area,
  tools: TANDUNA_MCP_TOOLS.filter((tool) => tool.name.split('.')[1] === area),
}));

const NOT_EXPOSED = ['billing', 'treasury', 'runners', 'capacity dispatch', 'releases', 'GitHub management', 'admin'];

const TOOL_COUNT = TANDUNA_MCP_TOOLS.length;

export function GuideMcpSetup() {
  return (
    <section className={styles.section} aria-labelledby="mcp-setup-title">
      <div className={styles.sectionHeadRow}>
        <h2 id="mcp-setup-title" className={styles.sectionTitle}>
          MCP connection setup
        </h2>
        <Tag tone="accent">Beta</Tag>
      </div>
      <p className={styles.sectionLede}>
        Connect Codex or Claude Code to your Tanduna account. Give your agent the setup brief, then complete sign-in yourself.
      </p>

      <AgentSetupButton />
      <dl className={styles.setup}>
        <div className={styles.setupRow}>
          <dt>Server address</dt>
          <dd>
            <code className={styles.code}>{MCP_ENDPOINT}</code>
            <span className={styles.setupDetail}>
              The authenticated Tanduna MCP endpoint. Add it to your client once; the commands below do that.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Sign-in</dt>
          <dd>
            <span className={styles.setupValue}>In your browser, with your Tanduna account</span>
            <span className={styles.setupDetail}>
              Your client opens Tanduna’s sign-in page. Use GitHub or email as on the website and approve access. Create
              your account and choose your username on the website first.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Codex</dt>
          <dd>
            <span className={styles.setupValue}>codex mcp add, then codex mcp login</span>
            <span className={styles.setupDetail}>
              Adds a server named tanduna and signs it in through your browser. codex mcp add replaces an existing entry
              with that name, so check it first with codex mcp get tanduna and pick another name if you want to keep it.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Claude Code</dt>
          <dd>
            <span className={styles.setupValue}>claude mcp add, then Authenticate in /mcp</span>
            <span className={styles.setupDetail}>
              Adds Tanduna next to your other MCP servers. Open /mcp inside Claude Code, pick tanduna and choose
              Authenticate to sign in through your browser.
            </span>
          </dd>
        </div>
      </dl>

      <h3 className={styles.subTitle}>Choose your client</h3>
      <pre className={styles.commands} tabIndex={0}>
        <code>{MCP_CONNECT_COMMANDS.join('\n')}</code>
      </pre>
      <ul className={styles.plainList}>
        <li>Run the login on the computer where your browser is; the browser returns to your client on that computer.</li>
        <li>Your client keeps and refreshes the access itself. You never paste a password or token into the terminal.</li>
        <li>Beta: browser sign-in from each client has not yet been confirmed end to end on tanduna.com. If it fails, tell us on the project channel.</li>
      </ul>

      <h3 className={styles.subTitle}>Check the connection</h3>
      <p className={styles.sectionLede}>{MCP_CONNECTION_CHECK}</p>
      <pre className={styles.commands} tabIndex={0}><code>{MCP_CHECK_COMMAND}</code></pre>
      <h3 className={styles.subTitle}>Your client configuration</h3>
      <p className={styles.sectionLede}>{MCP_CLIENT_SESSIONS}</p>
      <h3 className={styles.subTitle}>If sign-in or connection fails</h3>
      <dl className={styles.setup}>{MCP_RECOVERY.map(item => <div key={item.problem} className={styles.setupRow}><dt>{item.problem}</dt><dd>{item.action}</dd></div>)}</dl>
      <h3 className={styles.subTitle}>Find work and contributor needs</h3>
      <p className={styles.sectionLede}>{MCP_TASK_DISCOVERY}</p>
      <p className={styles.sectionLede}>{MCP_NEEDS_GUIDANCE}</p>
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
