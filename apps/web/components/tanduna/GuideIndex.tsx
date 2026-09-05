import Link from 'next/link';
import { GUIDE_GLOSSARY, GUIDE_SECTIONS, GUIDE_STATUS, guideHref } from './GuideContent';
import { Icon } from './Icon';
import { Tag } from './Tag';
import { CROWDFUNDING_REQUIREMENT } from './labels';
import styles from './Guide.module.css';

/**
 * Guide overview: what Tanduna is in three sentences, the five paths with their
 * first action, what works today against what is planned, and the words the
 * product uses.
 */
export function GuideIndex({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <header className={styles.head}>
        <p className={styles.kicker}>Guide</p>
        <h1 className={styles.title}>How Tanduna works</h1>
        <p className={styles.lede}>
          Tanduna is where open-source projects publish a plan, people join and vote on what comes next, and
          contributors take tasks with their own coding agents. Maintainers review every contribution on GitHub.
          Reading, joining, discussing and voting are free.
        </p>
        <div className={styles.headActions}>
          <Link href="/explore" className="td-btn td-btn-hero">
            Explore projects
          </Link>
          {signedIn ? (
            <Link href="/app" className="td-btn td-btn-lg">
              Open your home
            </Link>
          ) : (
            <Link href="/auth/sign-up" className="td-btn td-btn-lg">
              Create an account
            </Link>
          )}
        </div>
      </header>

      <section className={styles.section} aria-labelledby="paths-title">
        <h2 id="paths-title" className={styles.sectionTitle}>
          Choose your path
        </h2>
        <ol className={styles.paths}>
          {GUIDE_SECTIONS.map((section, index) => {
            const firstAction = section.steps.find((step) => step.action && !step.upcoming)?.action;
            return (
              <li key={section.slug} className={styles.pathCard}>
                <div className={styles.pathHead}>
                  <span className={styles.pathIndex}>{index + 1}</span>
                  <Icon name={section.icon} size={16} className={styles.pathIcon ?? ''} />
                </div>
                <h3 className={styles.pathTitle}>
                  <Link href={guideHref(section.slug)} className={styles.pathLink}>
                    {section.title}
                  </Link>
                </h3>
                <p className={styles.pathShort}>{section.short}</p>
                <div className={styles.pathActions}>
                  <Link href={guideHref(section.slug)} className="td-btn td-btn-sm">
                    Read the steps
                  </Link>
                  {firstAction ? (
                    <Link href={firstAction.href} className={styles.pathFirst}>
                      {firstAction.label}
                      <Icon name="arrow-right" size={12} />
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className={styles.section} aria-labelledby="status-title">
        <h2 id="status-title" className={styles.sectionTitle}>
          What works today
        </h2>
        <div className={styles.statusGrid}>
          <div className={styles.statusCol}>
            <p className={styles.statusHead}>
              <Tag tone="success">Ready now</Tag>
            </p>
            <ul className={styles.plainList}>
              {GUIDE_STATUS.ready.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className={styles.statusCol}>
            <p className={styles.statusHead}>
              <Tag tone="accent">Beta</Tag>
            </p>
            <ul className={styles.plainList}>
              {GUIDE_STATUS.beta.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className={styles.statusCol}>
            <p className={styles.statusHead}>
              <Tag tone="info">Upcoming</Tag>
            </p>
            <ul className={styles.plainList}>
              {GUIDE_STATUS.upcoming.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className={styles.fine}>{CROWDFUNDING_REQUIREMENT}</p>
      </section>

      <section className={styles.section} aria-labelledby="words-title">
        <h2 id="words-title" className={styles.sectionTitle}>
          Words you will see
        </h2>
        <dl className={styles.glossary}>
          {GUIDE_GLOSSARY.map((entry) => (
            <div key={entry.term} className={styles.glossaryRow}>
              <dt>{entry.term}</dt>
              <dd>{entry.meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
