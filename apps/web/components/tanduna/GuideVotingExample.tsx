import Link from 'next/link';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './Guide.module.css';

/**
 * Two worked examples of how ballots count, with made-up names and a made-up
 * policy. Labelled as an illustration on every block. The first is a policy
 * with no additions, so every ballot counts 1. The second is a policy with
 * capped role and tenure additions, which projects can configure today, plus
 * the contribution row the product has decided on but cannot count yet. Real
 * polls differ from one another; each shows its own rules under “How ballots
 * count”, reached through Explore.
 */

type ExampleMember = {
  name: string;
  role: string;
  days: number;
  confirmed: number;
  note?: string;
};

const POLICY = {
  roleAddition: { role: 'Maintainer', amount: 1, cap: 1 },
  tenure: { perDays: 30, amount: 1, cap: 2 },
  contribution: { amount: 1, cap: 2 },
  totalCap: 5,
};

const MEMBERS: ExampleMember[] = [
  { name: 'Ana', role: 'Maintainer', days: 95, confirmed: 0 },
  { name: 'Ben', role: 'Member', days: 40, confirmed: 2 },
  { name: 'Cy', role: 'Member', days: 400, confirmed: 5, note: 'Additions stop at their caps.' },
];

function tenureAddition(days: number): number {
  return Math.min(POLICY.tenure.cap, Math.floor(days / POLICY.tenure.perDays) * POLICY.tenure.amount);
}

function roleAddition(role: string): number {
  return role === POLICY.roleAddition.role ? Math.min(POLICY.roleAddition.cap, POLICY.roleAddition.amount) : 0;
}

function contributionAddition(confirmed: number): number {
  return Math.min(POLICY.contribution.cap, confirmed * POLICY.contribution.amount);
}

export function GuideVotingExample() {
  return (
    <section className={styles.section} aria-labelledby="example-title">
      <div className={styles.sectionHeadRow}>
        <h2 id="example-title" className={styles.sectionTitle}>
          Two examples
        </h2>
        <Tag tone="muted">Illustration</Tag>
      </div>
      <p className={styles.sectionLede}>
        Made-up names and a made-up policy, to show the arithmetic. No real project or poll is shown here. To see a
        real poll’s rules, open any public project from Explore and read “How ballots count” on one of its polls.
      </p>

      <div className={styles.exampleGrid}>
        <div className={styles.example}>
          <p className={styles.exampleHead}>
            <span>Equal weights</span>
            <Tag tone="neutral">Example policy</Tag>
          </p>
          <p className={styles.exampleText}>
            A project that publishes no role or time additions: every eligible member in the frozen roster counts 1.
            Some real polls work like this and others are weighted; each poll states its own rules under “How ballots
            count”.
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
                <th scope="col">Weight</th>
              </tr>
            </thead>
            <tbody>
              {MEMBERS.map((member) => (
                <tr key={member.name}>
                  <th scope="row">{member.name}</th>
                  <td>{member.role}</td>
                  <td className={styles.num}>1</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>
                  Total weight
                </th>
                <td className={styles.num}>{MEMBERS.length}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className={styles.example}>
          <p className={styles.exampleHead}>
            <span>A published weighted policy</span>
            <Tag tone="info">Example policy</Tag>
          </p>
          <p className={styles.exampleText}>
            Role and time-on-project additions with caps are what projects can configure today. The confirmed
            contributions row is the decided future rule, shown here to make the arithmetic clear.
          </p>
          <ul className={styles.plainList}>
            <li>Every eligible member starts at a base weight of 1.</li>
            <li>
              Role additions: +{POLICY.roleAddition.amount} for {POLICY.roleAddition.role}. A role adds at most{' '}
              {POLICY.roleAddition.cap}.
            </li>
            <li>
              Time on the project: +{POLICY.tenure.amount} for every {POLICY.tenure.perDays} days of membership, up to +
              {POLICY.tenure.cap}.
            </li>
            <li>
              Confirmed contributions: +{POLICY.contribution.amount} per contribution a maintainer confirmed, up to +
              {POLICY.contribution.cap}. <Tag tone="info">Upcoming</Tag> Not counted in any poll until confirmation
              exists.
            </li>
            <li>Pledged capacity: never counted.</li>
            <li>No single ballot counts more than {POLICY.totalCap}.</li>
          </ul>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Base</th>
                <th scope="col">Role</th>
                <th scope="col">Time</th>
                <th scope="col">Confirmed work</th>
                <th scope="col">Weight</th>
              </tr>
            </thead>
            <tbody>
              {MEMBERS.map((member) => {
                const role = roleAddition(member.role);
                const time = tenureAddition(member.days);
                const work = contributionAddition(member.confirmed);
                const sum = 1 + role + time + work;
                const weight = Math.min(POLICY.totalCap, sum);
                return (
                  <tr key={member.name}>
                    <th scope="row">
                      {member.name}
                      <span className={styles.tableSub}>
                        {member.role} · {member.days} days · {member.confirmed} confirmed
                      </span>
                    </th>
                    <td className={styles.num}>1</td>
                    <td className={styles.num}>+{role}</td>
                    <td className={styles.num}>+{time}</td>
                    <td className={styles.num}>+{work}</td>
                    <td className={styles.num}>
                      <b>{weight}</b>
                      {sum > weight ? <span className={styles.tableSub}>{sum}, capped</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className={styles.exampleText}>
            Dee joins the project after voting opened, so Dee is not in this poll’s roster and casts no ballot. Polls
            that open later include Dee.
          </p>
        </div>
      </div>

      <div className={styles.exampleFoot}>
        <p className={styles.fine}>
          A weight changes what a ballot counts, never whether an agent may run work. The tally is a signal; a
          maintainer records the decision.
        </p>
        <Link href="/explore" className="td-btn td-btn-sm">
          See real polls from Explore
          <Icon name="arrow-right" size={12} />
        </Link>
      </div>
    </section>
  );
}
