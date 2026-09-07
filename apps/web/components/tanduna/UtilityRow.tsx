import { FeedbackButton } from './FeedbackButton';
import styles from './UtilityRow.module.css';

/** Public, owner-approved contact address. The private forwarding destination never appears here. */
const CONTACT_MAILTO = 'mailto:hello@tanduna.com';

interface Props {
  /** Server-side: CONTACT_EMAIL_MODE === 'resend' and CONTACT_EMAIL_PUBLIC === 'true'. */
  email: boolean;
  /** Server-side: FEEDBACK_MODE === 'live'. */
  feedback: boolean;
}

/**
 * Quiet right-aligned utility row after page content: a native mailto link and
 * the Feedback control, each present only when its own server gate is on. The
 * layout renders this only when at least one is on, so the default is no row.
 * Server component; the only client code inside is the existing FeedbackButton.
 */
export function UtilityRow({ email, feedback }: Props) {
  return (
    <div className={styles.row}>
      {email ? (
        <a className="td-btn td-btn-ghost td-btn-sm" href={CONTACT_MAILTO}>
          Email
        </a>
      ) : null}
      {feedback ? <FeedbackButton /> : null}
    </div>
  );
}
