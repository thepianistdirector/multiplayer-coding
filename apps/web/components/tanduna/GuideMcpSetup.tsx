import { AgentSetupButton } from './AgentSetupButton';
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

const COMMANDS = [`curl -fsS ${MCP_HELPER_URL} -o ${MCP_HELPER_FILE}`, `# Codex, with GitHub sign-in`, `node ${MCP_HELPER_FILE} --github`, `# Or Claude Code, with GitHub sign-in`, `node ${MCP_HELPER_FILE} --client claude --github`];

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
        Connect Codex or Claude Code to your Tanduna account. Give your agent the setup brief, then complete sign-in yourself.
      </p>

      <AgentSetupButton />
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
            <span className={styles.setupValue}>GitHub in your browser, or confirmed Tanduna email/password in your terminal</span>
            <span className={styles.setupDetail}>
              Use --github for browser sign-in. Omit it for email/password. Register, confirm your email if needed, and finish username setup on the web first.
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
            <span className={styles.setupValue}>Use --client claude</span>
            <span className={styles.setupDetail}>The helper supplies Tanduna MCP settings for that Claude Code session. It does not write a permanent Claude configuration or change your other sessions.</span>
          </dd>
        </div>
      </dl>

      <h3 className={styles.subTitle}>Choose your client</h3>
      <pre className={styles.commands} tabIndex={0}>
        <code>{COMMANDS.join('\n')}</code>
      </pre>
      <ul className={styles.plainList}>
        <li>Requires Node.js (22 recommended) and your chosen client installed. Run the helper on the same computer as your browser.</li>
        <li>With --github, finish consent in your browser while the terminal stays open. Otherwise, enter your Tanduna email and password directly in the terminal. The helper starts your chosen client with a short-lived session.</li>
        <li>It does not print or save your password or the token. When the session expires, close that client process and run the helper again.</li>
        <li>A conflicting Codex entry is preserved. Review or rename it before trying again; the helper explains the conflict.</li>
      </ul>

      <h3 className={styles.subTitle}>Check the connection</h3>
      <p className={styles.sectionLede}>Open your client’s MCP menu (in Claude Code, /mcp), confirm Tanduna connects and inspect the available tools. Ask your agent to run tanduna.projects.search before making any changes. Registration and client setup are separate: a saved configuration alone is not a working session.</p>
      <h3 className={styles.subTitle}>If sign-in stalls</h3>
      <ul className={styles.plainList}>
        <li>GitHub returns to http://127.0.0.1:43821/tanduna-mcp/callback on this computer. If the browser does not open, use the URL shown in your terminal.</li>
        <li>If port 43821 is busy, close the earlier helper and retry. For remote terminals, run the helper on the computer with your browser instead.</li>
        <li>A 401 means the session needs a fresh login. For a 403, check your project membership and whether your role permits the action.</li>
        <li>Keep passwords and tokens out of agent conversations. Complete client account login yourself when Codex or Claude Code requires it.</li>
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

      <div className={styles.callout}>
        <Icon name="info" size={14} />
        <p>
          Tanduna will never ask you to paste browser cookies, session tokens copied from another site, or your
          provider’s API keys. Complete GitHub consent in your browser or enter Tanduna email/password locally. Your agent never needs your provider account credentials.
        </p>
      </div>
    </section>
  );
}
