import { Mark } from '../Mark';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { StatusDot } from './Tag';
import styles from './PublicCrowdfundingLanding.module.css';

/**
 * Project artwork for the landing. The four prepared community projects show
 * their AI-generated reference images from `GeneratedCover`: ideas to build from
 * zero, labelled as such, never screenshots of implemented software. The named
 * seed examples get a small interface illustration drawn from their own saved
 * tasks.
 */

/** Lucas Santana's four new open-source project plans, in the order the landing features them. */
export const PREPARED_CAMPAIGN_SLUGS = ['commonwild', 'motion-foundry', 'lore-commons', 'patchwork-studio'] as const;

/** The only seed records that may stand in as examples when no prepared project is saved. */
export const DEMO_EXAMPLE_SLUGS = ['neon-colony', 'localmind', 'pixel-commons', 'orbital-maps'] as const;

export type ArtTask = { id: string; title: string; status: string };
export type ArtCampaign = {
  slug: string;
  name: string;
  tagline: string;
  tasks: ArtTask[];
  pollTitle: string | null;
};
export type ArtVariant = 'stage' | 'card';

function cx(...parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => Boolean(part)).join(' ');
}

export function CampaignArt({ campaign, variant }: { campaign: ArtCampaign; variant: ArtVariant }) {
  const cover = generatedCover(campaign.slug);
  if (cover) {
    // The stage picture sits inside the first screen, so it loads eagerly; cards wait.
    return (
      <div className={cx(styles.art, styles.artGenerated)} data-variant={variant}>
        <GeneratedCover cover={cover} priority={variant === 'stage'} />
      </div>
    );
  }
  return <SavedWorkArt campaign={campaign} variant={variant} />;
}

/**
 * Interface illustration from saved data for the named seed examples: the
 * project's open tasks as a small task list and its poll as the next decision.
 */
function SavedWorkArt({ campaign, variant }: { campaign: ArtCampaign; variant: ArtVariant }) {
  const rows = campaign.tasks.slice(0, variant === 'stage' ? 4 : 3);
  return (
    <figure className={cx(styles.art, styles.artUi)} data-variant={variant}>
      <div className={styles.artWindow} aria-hidden="true">
        <div className={styles.artWindowBar}>
          <Mark size={12} />
          <span className={styles.artWindowName}>{campaign.name}</span>
          <span className={styles.artWindowMeta}>Tasks</span>
        </div>
        <ul className={styles.artRows}>
          {rows.map((task) => (
            <li key={task.id} className={styles.artRow}>
              <StatusDot kind="task" status={task.status} />
              <span className={styles.artRowTitle}>{task.title}</span>
            </li>
          ))}
          {rows.length === 0 ? <li className={cx(styles.artRow, styles.artRowEmpty)}>No tasks saved yet</li> : null}
        </ul>
        {campaign.pollTitle ? (
          <p className={styles.artPoll}>
            <Icon name="vote" size={12} />
            <span>{campaign.pollTitle}</span>
          </p>
        ) : null}
      </div>
      <figcaption className={styles.artNote}>Illustration from saved tasks</figcaption>
    </figure>
  );
}

/**
 * Original line illustrations for the three "how it works" columns. Thin strokes
 * on the section's muted tone with one mint highlight each; decorative, so the
 * SVG is hidden from assistive technology and the column text carries meaning.
 */
export function HowArt({ kind }: { kind: 'goal' | 'choose' | 'review' }) {
  const stroke = 'var(--border-strong)';
  const line = 'var(--text-secondary)';
  const mint = 'var(--accent-primary)';
  return (
    <svg
      className={styles.howArt}
      viewBox="0 0 220 140"
      fill="none"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'goal' ? (
        <>
          {/* Three stacked plan layers, the top one carrying the goal flag. */}
          <path d="M40 92 110 122 180 92 110 62z" stroke={stroke} />
          <path d="M40 78 110 108 180 78 110 48z" stroke={stroke} strokeDasharray="3 4" />
          <path d="M40 64 110 94 180 64 110 34z" stroke={line} />
          <path d="M110 34V10" stroke={line} />
          <path d="M110 10h26l-6 7 6 7h-26" stroke={mint} fill="rgba(76,201,162,0.12)" />
          <path d="M84 64h52M92 72h36" stroke={stroke} />
        </>
      ) : kind === 'choose' ? (
        <>
          {/* A task brief on the left, a capacity gauge on the right, one fork. */}
          <rect x="30" y="30" width="72" height="90" rx="6" stroke={line} />
          <path d="M44 48h44M44 60h44M44 72h30M44 84h40M44 96h24" stroke={stroke} />
          <path d="M44 108h20" stroke={mint} />
          <path d="M136 108a34 34 0 1 1 68 0" stroke={stroke} />
          <path d="M136 108a34 34 0 0 1 27-33" stroke={mint} strokeWidth="2.5" />
          <path d="M170 108 158 88" stroke={line} />
          <circle cx="170" cy="108" r="3" stroke={line} />
          <path d="M110 76h18M110 76 104 70M110 76l-6 6" stroke={stroke} />
        </>
      ) : (
        <>
          {/* Two branches meeting at review, resolved by a person's check. */}
          <path d="M40 30v50a20 20 0 0 0 20 20h40" stroke={line} />
          <path d="M40 110V30" stroke={stroke} />
          <circle cx="40" cy="30" r="5" stroke={line} />
          <circle cx="40" cy="110" r="5" stroke={stroke} />
          <path d="M100 100h30" stroke={stroke} strokeDasharray="3 4" />
          <rect x="130" y="82" width="56" height="36" rx="8" stroke={line} />
          <path d="M146 100l8 8 16-16" stroke={mint} strokeWidth="2" />
          <path d="M158 82V52a8 8 0 0 1 8-8h14" stroke={stroke} />
          <circle cx="186" cy="44" r="5" stroke={stroke} />
        </>
      )}
    </svg>
  );
}
