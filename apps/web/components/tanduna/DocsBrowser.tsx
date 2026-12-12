import { MCP_TASK_DISCOVERY, MCP_QUEST_PLAN, MCP_WRITE_RECOVERY } from '../../lib/mcp-guide-content';
import Link from 'next/link';
import { AgentSetupButton } from './AgentSetupButton';
import { BETA_POLICY, DOCS_QUICKSTART, MCP_STATUS, searchDocumentation } from '../../lib/docs-reference';
import { guideHref } from './GuideContent';
import { Icon } from './Icon';
import styles from './DocsBrowser.module.css';

export function DocsBrowser({ query = '' }: { query?: string }) {
  const { guides, tools, glossary } = searchDocumentation(query);
  const searching = Boolean(query.trim());
  const count = guides.length + tools.length + glossary.length;
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Documentation</h1>
          <p className={styles.lede}>Find a guide, a quest term or an MCP tool.</p>
          <form action="/docs" method="get" role="search" className={styles.search}>
            <label htmlFor="docs-query" className="sr-only">Search documentation</label>
            <div className="td-search">
              <Icon name="search" size={17} />
              <input key={query} id="docs-query" name="q" className="td-input" type="search" defaultValue={query} placeholder="Search docs" />
            </div>
            <button className="td-btn td-btn-primary" type="submit">Search</button>
            {searching ? <Link className="td-link" href="/docs">Clear</Link> : null}
          </form>
          <nav aria-label="Documentation shortcuts" className={styles.links}>
            <a href={searching ? '/docs#guides' : '#guides'}>Guides</a>
            <a href={searching ? '/docs#mcp' : '#mcp'}>MCP reference</a>
            <a href={searching ? '/docs#glossary' : '#glossary'}>Glossary</a>
            <a href="/llms-full.txt">Plain Markdown</a>
          </nav>
        </div>
        {!searching ? (
          <div className={styles.first}>
            <h2>Your first hour</h2>
            <p>Follow a quest from sign-up to a reviewed pull request.</p>
            <Link href="/docs/your-first-hour">Start the guide <Icon name="arrow-right" /></Link>
            <Link href="/docs/start-a-project">Guide for maintainers <Icon name="arrow-right" /></Link>
          </div>
        ) : null}
      </header>
      {searching ? (
        <p className={styles.result} role="status">{count} {count === 1 ? 'result' : 'results'} for “{query}”</p>
      ) : (
        <section className={styles.section} aria-labelledby="quickstart-title">
          <h2 id="quickstart-title">Quickstart</h2>
          <ol className={styles.quickstart}>
            {DOCS_QUICKSTART.map((step, index) => (
              <li key={step.title}>
                <span className={styles.number}>{index + 1}</span>
                <h3>{step.title}</h3><p>{step.body}</p>
                <Link href={step.href}>{step.action} <Icon name="arrow-right" size={13} /></Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {count === 0 ? (
        <div className={styles.empty}>
          <h2>No matching guides or tools.</h2>
          <p>Try a shorter phrase such as “claim”, “brief” or “projects”.</p>
          <Link href="/docs" className="td-btn">Show all documentation</Link>
        </div>
      ) : null}
      {guides.length > 0 ? (
        <section id="guides" className={styles.section} aria-labelledby="guides-title">
          <h2 id="guides-title">Guides</h2>
          <ul className={styles.guides}>
            {guides.map((guide) => (
              <li key={guide.slug}>
                <Link href={guideHref(guide.slug)}><Icon name={guide.icon} size={18} /><span><strong>{guide.title}</strong><span>{guide.short}</span></span><Icon name="arrow-right" size={15} /></Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {tools.length > 0 ? (
        <section id="mcp" className={styles.section} aria-labelledby="mcp-title">
          <h2 id="mcp-title">MCP tool reference <span className={styles.badge}>Beta</span></h2>
          <p>{MCP_STATUS}</p>
          <AgentSetupButton />
          <div className={styles.links}>
            <Link href="/docs/connect-through-mcp#mcp-setup-title">Set up MCP <Icon name="arrow-right" size={13} /></Link>
            <a href="/llms-full.txt">Tool schemas in Markdown</a>
          </div>
          <p className={styles.endpoint}>Endpoint <code>https://tanduna.com/api/mcp</code></p>
          <ul className={styles.tools}>
            {tools.map((tool) => (
              <li key={tool.name}>
                <details>
                  <summary>
                    <code>{tool.name}</code>
                    <span className={styles.badge} data-read={tool.annotations.readOnlyHint}>{tool.annotations.readOnlyHint ? 'Read' : 'Write'}</span>
                    <Icon name="chevron-down" size={14} />
                  </summary>
                  <p>{tool.description}</p>
                  <p className={styles.inputLabel}>Input schema</p>
                  <pre tabIndex={0} aria-label={`${tool.name} input schema`}><code>{JSON.stringify(tool.inputSchema, null, 2)}</code></pre>
                </details>
              </li>
            ))}
          </ul>
          <p className={styles.note}>{MCP_TASK_DISCOVERY}</p>
          <p className={styles.note}>{MCP_QUEST_PLAN}</p>
          <p className={styles.note}>{MCP_WRITE_RECOVERY}</p>
          <p className={styles.note}>Use returned project and task IDs. Read a quest before updating it: the MCP update tool replaces its complete revision fields. Claim and release quests in the web workspace or through the corresponding MCP tools.</p>
        </section>
      ) : null}
      {glossary.length > 0 ? (
        <section id="glossary" className={styles.section} aria-labelledby="glossary-title">
          <h2 id="glossary-title">Glossary</h2>
          <dl className={styles.glossary}>
            {glossary.map((entry) => (
              <div key={entry.term}><dt><strong>{entry.term}</strong></dt><dd>{entry.meaning}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}
      {!searching ? (
        <section className={styles.section} aria-labelledby="beta-title">
          <h2 id="beta-title">During beta</h2>
          <p>{BETA_POLICY}</p>
          <p>GitHub remains the record for code and reviews.</p>
          <nav className={styles.links} aria-label="Agent documentation"><a href="/llms.txt">Agent index</a><a href="/llms-full.txt">Full Markdown reference</a></nav>
        </section>
      ) : null}
    </main>
  );
}
