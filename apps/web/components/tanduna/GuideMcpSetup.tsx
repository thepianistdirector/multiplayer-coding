import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/**
 * The beta MCP connection, as implemented by the backend owner: the endpoint,
 * the public helper download, the two commands, what the helper does and does
 * not do, and the exact tool surface. Root confirms the integrated endpoint at
 * runtime before any deployment claim, so the block is labelled beta and the
 * verification line says what is still pending. Change values here only.
 */

export const MCP_ENDPOINT = 'https://tanduna.com/api/mcp';
export const MCP_HELPER_URL = 'https://tanduna.com/downloads/tanduna-mcp-codex-login.mjs';
export const MCP_HELPER_FILE = 'tanduna-mcp-codex-login.mjs';

const COMMANDS = [`curl -fsS ${MCP_HELPER_URL} -o ${MCP_HELPER_FILE}`, `node ${MCP_HELPER_FILE}`];

type ToolGroup = { area: string; tools: string[]; meaning: string };

const TOOL_GROUPS: ToolGroup[] = [
  { area: 'Projects', tools: ['search', 'get', 'create', 'join'], meaning: 'Find and read projects, start one, join one for free.' },
  {
    area: 'Tasks',
    tools: ['list', 'get', 'brief', 'create', 'update'],
    meaning: 'Read a project’s tasks and a task’s Markdown brief; create or update tasks where your role allows.',
  },
  {
    area: 'Proposals',
    tools: ['list', 'get', 'create', 'open_vote', 'vote'],
    meaning: 'Read and write proposals; open voting as a maintainer; cast or replace your own ballot.',
  },
  { area: 'Channels', tools: ['post_message'], meaning: 'Post a message in a project channel as yourself.' },
];

const NOT_EXPOSED = ['billing', 'treasury', 'runners', 'capacity dispatch', 'releases', 'GitHub management', 'admin'];

const TOOL_COUNT = TOOL_GROUPS.reduce((total, group) => total + group.tools.length, 0);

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
        These settings match the current implementation. The maintainers confirm the integrated endpoint at runtime
        before any deployment claim; until then, treat the connection as beta and expect the address to answer only
        once that confirmation is recorded below.
      </p>

      <dl className={styles.setup}>
        <div className={styles.setupRow}>
          <dt>Server address</dt>
          <dd>
            <code className={styles.code}>{MCP_ENDPOINT}</code>
            <span className={styles.setupDetail}>
              The authenticated Tanduna MCP endpoint. The helper reads its public configuration from the endpoint’s
              config path, so you do not type this anywhere.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Sign-in</dt>
          <dd>
            <span className={styles.setupValue}>Your confirmed Tanduna email and password, typed into the helper locally</span>
            <span className={styles.setupDetail}>
              Accounts that sign in only with GitHub cannot use the beta helper yet; they keep using the web workspace,
              where the same actions are available. Signing in from Codex directly through OAuth is upcoming.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Helper</dt>
          <dd>
            <a href={MCP_HELPER_URL} className={styles.code}>
              {MCP_HELPER_URL}
            </a>
            <span className={styles.setupDetail}>
              A single Node script. Read it before running it if you like; it is the same file the commands below
              download.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Codex</dt>
          <dd>
            <span className={styles.setupValue}>Configured by the helper</span>
            <span className={styles.setupDetail}>
              The helper adds a named Tanduna MCP server to Codex when none exists and leaves an existing entry with
              different settings untouched. There is no configuration to copy by hand.
            </span>
          </dd>
        </div>
        <div className={styles.setupRow}>
          <dt>Claude Code</dt>
          <dd>
            <span className={styles.pending}>Not covered</span>
            <span className={styles.setupDetail}>The beta helper starts Codex only. No verified setup exists for other agents yet.</span>
          </dd>
        </div>
      </dl>

      <h3 className={styles.subTitle}>Run these two commands</h3>
      <pre className={styles.commands} tabIndex={0}>
        <code>{COMMANDS.join('\n')}</code>
      </pre>
      <ul className={styles.plainList}>
        <li>Requires Node and Codex installed on the computer where you run them.</li>
        <li>The helper asks for your email and password in the terminal, then starts Codex with a short-lived access token in that process’s environment.</li>
        <li>It does not print or save your password or the token. When the token expires, close Codex and run the helper again.</li>
        <li>An existing Tanduna MCP entry with different settings is preserved, not overwritten.</li>
      </ul>

      <h3 className={styles.subTitle}>What the tools cover</h3>
      <p className={styles.sectionLede}>
        {TOOL_COUNT} scoped tools, each running with your own permissions. Not the whole platform: {NOT_EXPOSED.join(', ')}{' '}
        are not exposed.
      </p>
      <dl className={styles.tools}>
        {TOOL_GROUPS.map((group) => (
          <div key={group.area} className={styles.toolGroup}>
            <dt>{group.area}</dt>
            <dd>
              <ul className={styles.toolList}>
                {group.tools.map((tool) => (
                  <li key={tool}>
                    <code>{tool}</code>
                  </li>
                ))}
              </ul>
              <span className={styles.setupDetail}>{group.meaning}</span>
            </dd>
          </div>
        ))}
      </dl>

      <p className={styles.setupStamp}>
        Status: beta. Implementation and tests exist; integrated endpoint runtime confirmation by the maintainers is
        pending before any deployment claim.
      </p>
      <div className={styles.callout}>
        <Icon name="info" size={14} />
        <p>
          Tanduna will never ask you to paste browser cookies, session tokens copied from another site, or your
          provider’s API keys. The helper asks for your Tanduna email and password only, on your own machine. If a
          page or message asks for anything else, it is not Tanduna.
        </p>
      </div>
    </section>
  );
}
