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
import { GuideVotingExample } from './GuideVotingExample';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/**
 * One guide section: breadcrumb, title and lede, what you need, numbered steps
 * with one action each, any section-specific illustration, the honest limits,
 * and the neighbouring sections.
 */
export function GuideSection({ section }: { section: GuideSectionData }) {
  const index = GUIDE_SECTIONS.findIndex((item) => item.slug === section.slug);
  const previous = index > 0 ? GUIDE_SECTIONS[index - 1] : null;
  const next = index >= 0 && index < GUIDE_SECTIONS.length - 1 ? GUIDE_SECTIONS[index + 1] : null;
  const upcomingCount = section.steps.filter((step) => step.upcoming).length;

  return (
    <>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <ol>
          <li>
            <Link href="/guide">Guide</Link>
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
          {section.steps.length} steps
          {upcomingCount > 0 ? <> · {upcomingCount} marked upcoming</> : null}
        </p>
      </header>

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
                <h3 className={styles.stepTitle}>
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

      {section.extra === 'voting-example' ? <GuideVotingExample /> : null}
      {section.extra === 'mcp-setup' ? <GuideMcpSetup /> : null}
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
          <Link href="/guide" className={styles.pagerLink}>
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
          <Link href="/explore" className={`${styles.pagerLink ?? ''} ${styles.pagerNext ?? ''}`}>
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
 * documents; there is no built product, funding or automatic execution. The
 * Tanduna page for each project is the saved plan; whether the platform records
 * the crowdfunding confirmation is shown on that page, not asserted here.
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
        under the {PREPARED_PROJECTS_LICENSE} license holding its plan. No product is built, nothing is funded, no work
        runs automatically, and the repositories contain the plan documents only, no source code yet.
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
      <p className={styles.fine}>
        Reading and joining these plans is free. Whether a project has met the crowdfunding requirement is recorded on
        its own Tanduna page; a public repository and license alone do not open a campaign.
      </p>
    </section>
  );
}

/**
 * The cost facts that are settled: unlimited free creation during beta, what
 * stays free and for whom, and that after-beta creator plans are scoped to
 * publishing campaigns and listed on the pricing page. Nothing here activates a
 * plan, counts a slot or opens a checkout.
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
        during beta stay free after it. Reading, joining, discussing and voting are free. Creator plans for
        publishing after beta are on the pricing page; nothing is charged during beta.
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
