import Link from 'next/link';
import {
  GUIDE_SECTIONS,
  CREATOR_PLAN_QUOTE,
  PREPARED_PROJECTS,
  PREPARED_PROJECTS_LICENSE,
  guideHref,
  type GuideSectionData,
} from './GuideContent';
import { GuideMcpSetup } from './GuideMcpSetup';
import { AgentSetupButton } from './AgentSetupButton';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/**
 * One guide section: breadcrumb, title and lede, what you need, numbered steps
 * with one action each, any section-specific illustration, the honest limits,
 * and the neighbouring sections.
 */
export function GuideSection({ section, signedIn = false }: { section: GuideSectionData; signedIn?: boolean }) {
  const index = GUIDE_SECTIONS.findIndex((item) => item.slug === section.slug);
  const previous = index > 0 ? GUIDE_SECTIONS[index - 1] : null;
  const next = index >= 0 && index < GUIDE_SECTIONS.length - 1 ? GUIDE_SECTIONS[index + 1] : null;
  const upcomingCount = section.steps.filter((step) => step.upcoming).length;

  return (
    <>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <ol>
          <li>
            <Link href="/docs">Docs</Link>
            <Icon name="chevron-right" size={12} />
          </li>
          <li>
            <span aria-current="page">{section.title}</span>
          </li>
        </ol>
      </nav>

      <header className={styles.head}>
        <h1 className={styles.title}>{section.title}</h1>
        <p className={styles.lede}>{section.lede}</p>
        {section.slug === 'work-with-your-agent' ? <AgentSetupButton /> : null}
        <p className={styles.meta}>
          {section.extra === 'mcp-setup' ? 'Sign in through your browser' : `${section.steps.length} steps`}
          {upcomingCount > 0 ? <> · {upcomingCount} marked upcoming</> : null}
        </p>
        <nav className={styles.jumps} aria-label="On this page">
          <a href="#steps-title">{section.extra === 'mcp-setup' ? 'Get started' : 'Steps'}</a>
          {section.extra === 'mcp-setup' ? (
            <>
              <a href="#mcp-setup-title">Choose client</a>
              <a href="#check-connection">Test a read</a>
              <a href="#connection-recovery">Troubleshooting</a>
            </>
          ) : null}
          {section.extra === 'creator-plans' ? <a href="#plans-title">Cost</a> : null}
          {section.extra === 'prepared-projects' ? <a href="#prepared-title">Projects</a> : null}
          <a href="#limits-title">Limits</a>
        </nav>
      </header>

      {section.extra === 'mcp-setup' ? <GuideMcpSetup signedIn={signedIn} /> : (
        <>
          <section className={styles.section} aria-labelledby="needs-title">
            <h2 id="needs-title" className={styles.sectionTitle}>
              Before you start
            </h2>
            <ul className={styles.plainList}>
              {section.needs.map((need) => (
                <li key={need}>{need}</li>
              ))}
            </ul>
          </section>

          <section className={styles.section} aria-labelledby="steps-title">
            <h2 id="steps-title" className={styles.sectionTitle}>
              Steps
            </h2>
            <ol className={styles.steps}>
              {section.steps.map((step, position) => (
                <li key={step.title} className={styles.step} data-upcoming={step.upcoming ? 'true' : undefined}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {position + 1}
                  </span>
                  <div className={styles.stepBody}>
                    <h3 id={`step-${position + 1}`} className={styles.stepTitle}>
                      {step.title}
                      {step.upcoming ? <Tag tone="info">Upcoming</Tag> : null}
                      {step.beta ? <Tag tone="accent">Beta</Tag> : null}
                    </h3>
                    <p className={styles.stepText}>{step.body}</p>
                    {step.action || step.secondaryActions ? (
                      <div className={styles.stepActions}>
                        {step.action ? (
                          <Link href={step.action.href} className={`td-btn td-btn-sm ${styles.stepAction ?? ''}`}>
                            {step.action.label}
                            <Icon name="arrow-right" size={12} />
                          </Link>
                        ) : null}
                        {step.secondaryActions?.map((link) => (
                          <Link key={link.href} href={link.href} className={styles.stepSecondary}>
                            {link.label}
                          </Link>
                        ))}
                      </div>
                    ) : null}
                    {step.note ? <p className={styles.stepNote}>{step.note}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
      {section.extra === 'creator-plans' ? <CreatorPlans /> : null}
      {section.extra === 'prepared-projects' ? <PreparedProjects /> : null}

      <section className={`${styles.section ?? ''} ${styles.limits ?? ''}`} aria-labelledby="limits-title">
        <h2 id="limits-title" className={styles.sectionTitle}>
          What this does not do
        </h2>
        <ul className={styles.plainList}>
          {section.limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </section>

      <nav aria-label="Neighbouring sections" className={styles.pager}>
        {previous ? (
          <Link href={guideHref(previous.slug)} className={styles.pagerLink}>
            <span className={styles.pagerLabel}>Previous</span>
            <span className={styles.pagerTitle}>{previous.title}</span>
          </Link>
        ) : (
          <Link href="/docs" className={styles.pagerLink}>
            <span className={styles.pagerLabel}>Back to</span>
            <span className={styles.pagerTitle}>Overview</span>
          </Link>
        )}
        {next ? (
          <Link href={guideHref(next.slug)} className={`${styles.pagerLink ?? ''} ${styles.pagerNext ?? ''}`}>
            <span className={styles.pagerLabel}>Next</span>
            <span className={styles.pagerTitle}>{next.title}</span>
          </Link>
        ) : (
          <Link href="/projects" className={`${styles.pagerLink ?? ''} ${styles.pagerNext ?? ''}`}>
            <span className={styles.pagerLabel}>Now</span>
            <span className={styles.pagerTitle}>Explore projects</span>
          </Link>
        )}
      </nav>
    </>
  );
}

/**
 * The published idea projects planned from zero, with their real public
 * repositories. Each repository is public under AGPL-3.0-only and holds the plan
 * documents; there is no built product. The Tanduna page for each project is the
 * saved plan.
 */
function PreparedProjects() {
  return (
    <section className={styles.section} aria-labelledby="prepared-title">
      <div className={styles.sectionHeadRow}>
        <h2 id="prepared-title" className={styles.sectionTitle}>
          {PREPARED_PROJECTS.length} projects planned from zero
        </h2>
        <Tag tone="muted">In preparation</Tag>
      </div>
      <p className={styles.sectionLede}>
        These projects on Tanduna were started from nothing by their creator. Each has a public GitHub repository
        under the {PREPARED_PROJECTS_LICENSE} license holding its plan. No product is built yet: the repositories contain
        the plan documents only, no source code.
      </p>
      <ul className={styles.repoList}>
        {PREPARED_PROJECTS.map((project) => (
          <li key={project.slug} className={styles.repoRow}>
            <div className={styles.repoMain}>
              <Link href={`/projects/${project.slug}`} className={styles.repoName}>
                {project.name}
              </Link>
              <span className={styles.repoMeta}>Plan on Tanduna · {PREPARED_PROJECTS_LICENSE}</span>
            </div>
            <a href={project.repository} className={styles.repoLink} rel="noreferrer">
              {project.repository.replace('https://', '')}
              <Icon name="external" size={12} />
            </a>
          </li>
        ))}
      </ul>
      <p className={styles.fine}>Reading and joining these plans is free.</p>
    </section>
  );
}

/**
 * The cost facts that are settled: unlimited free creation during beta, and
 * what stays free and for whom.
 */
function CreatorPlans() {
  return (
    <section className={styles.section} aria-labelledby="plans-title">
      <div className={styles.sectionHeadRow}>
        <h2 id="plans-title" className={styles.sectionTitle}>
          What it costs
        </h2>
        <Tag tone="accent">Beta</Tag>
      </div>
      <p className={styles.sectionLede}>
        During beta, everyone may create unlimited public and private projects for free. Public projects created
        during beta stay free after it. Reading and joining are free. Nothing is charged
        during beta.
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">What</th>
            <th scope="col">Applies to</th>
            <th scope="col">Cost</th>
          </tr>
        </thead>
        <tbody>
          {CREATOR_PLAN_QUOTE.map((plan) => (
            <tr key={plan.plan}>
              <th scope="row">{plan.plan}</th>
              <td>{plan.campaigns}</td>
              <td>{plan.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.fine}>
        A campaign is an open-source project with a public GitHub repository. Tanduna’s Public setting is only
        visibility, a private project is not a campaign, and neither changes any of the above.
      </p>
    </section>
  );
}
