import { Mark } from '../Mark';
import { Icon } from './Icon';
import { StatusDot } from './Tag';
import styles from './PublicCrowdfundingLanding.module.css';

/**
 * Project artwork for the landing. The four new community projects get original
 * concept illustrations of the work they intend to do, drawn inline as SVG on the
 * landing's palette: marketing concepts, not screenshots and not implemented
 * software. The named seed examples get a small interface illustration drawn from
 * their own saved tasks. No image asset is used and nothing is downloaded.
 */

/** Lucas Santana's four new open-source project plans, in the order the landing features them. */
export const PREPARED_CAMPAIGN_SLUGS = ['commonwild', 'motion-foundry', 'lore-commons', 'patchwork-studio'] as const;

/** The only seed records that may stand in as examples when no prepared project is saved. */
export const DEMO_EXAMPLE_SLUGS = ['neon-colony', 'localmind', 'pixel-commons', 'orbital-maps'] as const;

type Concept = 'island' | 'motion' | 'sources' | 'builder';
const CONCEPTS: Record<string, Concept> = {
  commonwild: 'island',
  'motion-foundry': 'motion',
  'lore-commons': 'sources',
  'patchwork-studio': 'builder',
};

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
  const concept = CONCEPTS[campaign.slug];
  if (concept) return <ConceptArt campaign={campaign} variant={variant} concept={concept} />;
  return <SavedWorkArt campaign={campaign} variant={variant} />;
}

/* Shared strokes: structure is quiet, key elements are readable, one mint highlight, one amber accent. */
const STRUCTURE = 'rgba(255, 255, 255, 0.22)';
const LINE = 'var(--text-secondary)';
const MINT = 'var(--accent-primary)';
const MINT_SOFT = 'rgba(76, 201, 162, 0.16)';
const AMBER = 'var(--warning)';
const FILL = 'rgba(255, 255, 255, 0.035)';
const PANEL = '#0f1011';

/**
 * Concept illustration of the intended work plus the first saved task as a
 * strip, so the picture always points at something the project actually plans.
 * The drawing keeps its top clear for that strip.
 */
function ConceptArt({ campaign, variant, concept }: { campaign: ArtCampaign; variant: ArtVariant; concept: Concept }) {
  const first = campaign.tasks[0] ?? null;
  return (
    <figure className={cx(styles.art, styles.artConcept)} data-variant={variant} data-concept={concept}>
      <svg
        className={styles.artSvg}
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {concept === 'island' ? (
          <IslandSettlement />
        ) : concept === 'motion' ? (
          <MotionTimeline />
        ) : concept === 'sources' ? (
          <SourceNotes />
        ) : (
          <AppBuilder />
        )}
      </svg>
      {first ? (
        <p className={styles.artStrip}>
          <StatusDot kind="task" status={first.status} />
          <span className={styles.artStripLabel}>Planned</span>
          <span className={styles.artStripTitle}>{first.title}</span>
        </p>
      ) : null}
      <figcaption className={styles.artNote}>Concept illustration of the intended work</figcaption>
    </figure>
  );
}

/* Commonwild -------------------------------------------------------------- */

function Hut({ x, y, lit = false }: { x: number; y: number; lit?: boolean }) {
  return (
    <g>
      <path
        d={`M${x - 9} ${y + 9} V${y} l9 -8 9 8 V${y + 9}z`}
        fill={lit ? MINT_SOFT : PANEL}
        stroke={lit ? MINT : LINE}
        strokeWidth="1.3"
      />
      <rect x={x - 2.5} y={y + 3} width="5" height="6" rx="1" stroke={lit ? MINT : STRUCTURE} strokeWidth="1" />
    </g>
  );
}

function Tree({ x, y, size = 6 }: { x: number; y: number; size?: number }) {
  return (
    <g>
      <path d={`M${x} ${y + 8} V${y + size - 2}`} stroke={STRUCTURE} strokeWidth="1.2" />
      <circle cx={x} cy={y} r={size} fill="rgba(76, 201, 162, 0.08)" stroke={LINE} strokeWidth="1.2" />
    </g>
  );
}

/** Commonwild: a shared island seen from above, huts around a lit hearth, a plot being restored, boats arriving. */
function IslandSettlement() {
  return (
    <>
      <path d="M12 136 Q56 128 100 137 T190 136 T308 133" stroke={STRUCTURE} strokeWidth="1" />
      <path d="M28 154 Q78 147 130 156 T244 153 T312 151" stroke={STRUCTURE} strokeWidth="1" opacity="0.7" />
      <path d="M296 118 Q306 112 318 116" stroke={STRUCTURE} strokeWidth="1" />
      <path
        d="M40 112 C50 86 94 70 150 66 S258 70 284 96 S266 128 202 130 S62 134 40 112z"
        fill={FILL}
        stroke={LINE}
        strokeWidth="1.6"
      />
      <path d="M70 118 C104 106 132 112 162 100 S212 86 244 94" stroke={STRUCTURE} strokeWidth="1.2" strokeDasharray="3 4" />
      <Tree x={68} y={98} />
      <Tree x={196} y={80} size={7} />
      <Tree x={258} y={106} size={5} />
      <Tree x={266} y={86} size={4} />
      <Hut x={104} y={92} />
      <Hut x={142} y={82} lit />
      <Hut x={224} y={90} />
      <circle cx="178" cy="112" r="13" fill={MINT_SOFT} />
      <circle cx="178" cy="112" r="3" fill={MINT} />
      <path d="M174 106 q4 -8 8 0" stroke={MINT} strokeWidth="1.2" />
      <rect x="110" y="106" width="30" height="16" rx="3" stroke={AMBER} strokeDasharray="3 3" />
      <path d="M117 118 v-6 M125 118 v-8 M133 118 v-5" stroke={AMBER} strokeWidth="1.2" />
      <path d="M288 142 h16 l-3 5 h-9z" stroke={LINE} strokeWidth="1.2" />
      <path d="M296 142 v-7 l6 4" stroke={STRUCTURE} strokeWidth="1" />
    </>
  );
}

/* Motion Foundry ---------------------------------------------------------- */

const WAVE = [3, 6, 4, 8, 5, 2, 7, 4, 6, 3, 8, 5, 3, 6, 4, 7, 2, 5, 6, 3, 7, 4, 5, 8, 3, 6, 4, 2, 6, 5, 7, 3];

/** Motion Foundry: a preview frame over a ruler and three tracks (clips, title, audio) with the playhead across them. */
function MotionTimeline() {
  const wave = WAVE.map((amp, i) => `${i === 0 ? 'M' : 'L'}${30 + i * 8.3} ${162 - amp} L${34 + i * 8.3} ${162 + amp}`).join(' ');
  return (
    <>
      <rect x="112" y="30" width="96" height="54" rx="6" fill={FILL} stroke={LINE} />
      <path d="M154 47 l14 10 -14 10z" fill={MINT} />
      <rect x="236" y="38" width="58" height="18" rx="9" stroke={AMBER} />
      <path d="M254 43 v8 M250 47 l4 4 4 -4 M264 47 h14" stroke={AMBER} strokeWidth="1.2" />
      <path d="M24 100 H296" stroke={STRUCTURE} />
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} d={`M${24 + i * 24.7} 100 v${i % 3 === 0 ? 6 : 3}`} stroke={STRUCTURE} />
      ))}
      <rect x="24" y="112" width="272" height="16" rx="3" stroke={STRUCTURE} />
      <rect x="28" y="114" width="80" height="12" rx="2" fill={FILL} stroke={LINE} />
      <rect x="112" y="114" width="60" height="12" rx="2" fill={FILL} stroke={LINE} />
      <rect x="176" y="114" width="96" height="12" rx="2" fill={MINT_SOFT} stroke={MINT} />
      <path d="M40 120 h16 M124 120 h16 M190 120 h30" stroke={STRUCTURE} strokeWidth="1" />
      <rect x="24" y="134" width="272" height="14" rx="3" stroke={STRUCTURE} />
      <rect x="120" y="136" width="46" height="10" rx="2" fill={FILL} stroke={LINE} />
      <path d="M138 138.5 h8 M142 138.5 v5" stroke={LINE} strokeWidth="1.2" />
      <rect x="24" y="152" width="272" height="20" rx="3" stroke={STRUCTURE} />
      <path d={wave} stroke={LINE} strokeWidth="1" />
      <path d="M204 94 V174" stroke={MINT} strokeWidth="1.6" />
      <path d="M198 90 h12 l-6 7z" fill={MINT} />
    </>
  );
}

/* Lore Commons ------------------------------------------------------------ */

/** Lore Commons: a source document with two cited passages, notes that quote them, and the links between. */
function SourceNotes() {
  return (
    <>
      <rect x="24" y="30" width="150" height="16" rx="8" stroke={STRUCTURE} />
      <circle cx="35" cy="38" r="3.5" stroke={LINE} strokeWidth="1.2" />
      <path d="M38 41 l3 3 M48 38 h58" stroke={LINE} strokeWidth="1.1" />
      <rect x="24" y="58" width="98" height="110" rx="6" fill={FILL} stroke={LINE} />
      <path d="M36 74 h60 M36 86 h72 M36 122 h66 M36 158 h44" stroke={STRUCTURE} strokeWidth="1.3" />
      <rect x="34" y="94" width="76" height="12" rx="2" fill={MINT_SOFT} />
      <path d="M38 100 h68" stroke={MINT} strokeWidth="1.3" />
      <rect x="34" y="130" width="70" height="12" rx="2" fill="rgba(255, 255, 255, 0.05)" />
      <path d="M38 136 h58" stroke={LINE} strokeWidth="1.3" />
      <rect x="112" y="97" width="6" height="6" rx="1.5" fill={MINT} />
      <rect x="112" y="133" width="6" height="6" rx="1.5" stroke={MINT} strokeWidth="1.2" />
      <path d="M118 100 C150 100 154 74 182 74" stroke={MINT} strokeWidth="1.3" />
      <path d="M118 136 C160 136 164 128 198 128" stroke={MINT} strokeWidth="1.3" opacity="0.8" />
      <rect x="182" y="56" width="114" height="46" rx="6" fill={PANEL} stroke={LINE} />
      <path d="M194 70 h60 M194 82 h84 M194 92 h40" stroke={STRUCTURE} strokeWidth="1.3" />
      <path d="M194 70 h60" stroke={MINT} strokeWidth="1.3" />
      <rect x="198" y="112" width="98" height="44" rx="6" fill={PANEL} stroke={LINE} />
      <path d="M210 126 h50 M210 138 h72 M210 148 h30" stroke={STRUCTURE} strokeWidth="1.3" />
      <path d="M240 102 V112" stroke={STRUCTURE} strokeDasharray="2 3" />
      <circle cx="290" cy="46" r="3" stroke={AMBER} strokeWidth="1.2" />
      <path d="M284 40 l12 12" stroke={AMBER} strokeWidth="1" opacity="0.6" />
    </>
  );
}

/* Patchwork Studio ---------------------------------------------------------- */

/** Patchwork Studio: a data table, a form that adds a row, a view built from it, and an export bracket. */
function AppBuilder() {
  return (
    <>
      <rect x="24" y="36" width="142" height="94" rx="6" fill={FILL} stroke={LINE} />
      <path d="M24 54 H166" stroke={LINE} />
      <path d="M24 72 H166 M24 90 H166 M24 108 H166" stroke={STRUCTURE} />
      <path d="M72 36 V130 M120 36 V130" stroke={STRUCTURE} />
      <path d="M32 45 h22 M80 45 h22 M128 45 h22" stroke={LINE} strokeWidth="1.4" />
      <path d="M32 63 h26 M80 63 h18 M128 63 h28 M32 81 h20 M80 81 h26 M128 81 h20 M32 99 h28 M80 99 h16 M128 99 h24" stroke={STRUCTURE} strokeWidth="1.3" />
      <rect x="25" y="109" width="140" height="20" fill={MINT_SOFT} />
      <path d="M32 119 h24 M80 119 h22 M128 119 h26" stroke={MINT} strokeWidth="1.3" />
      <rect x="186" y="36" width="110" height="70" rx="6" fill={PANEL} stroke={LINE} />
      <path d="M196 48 h30" stroke={STRUCTURE} strokeWidth="1.2" />
      <rect x="196" y="53" width="90" height="10" rx="3" stroke={STRUCTURE} />
      <rect x="196" y="68" width="90" height="10" rx="3" stroke={STRUCTURE} />
      <path d="M200 73 h34" stroke={LINE} strokeWidth="1.2" />
      <rect x="196" y="86" width="42" height="12" rx="6" fill={MINT} />
      <path d="M186 92 C170 92 172 119 165 119" stroke={MINT} strokeWidth="1.3" strokeDasharray="3 3" />
      <rect x="186" y="118" width="110" height="52" rx="6" stroke={STRUCTURE} />
      <rect x="194" y="126" width="42" height="36" rx="3" fill={FILL} stroke={STRUCTURE} />
      <path d="M200 134 h22 M200 142 h30 M200 150 h18" stroke={STRUCTURE} strokeWidth="1.2" />
      <rect x="244" y="126" width="44" height="14" rx="3" stroke={STRUCTURE} />
      <rect x="244" y="148" width="44" height="14" rx="3" stroke={STRUCTURE} />
      <rect x="30" y="142" width="26" height="20" rx="3" stroke={AMBER} />
      <path d="M43 156 v-9 M39 151 l4 -4 4 4" stroke={AMBER} strokeWidth="1.2" />
      <path d="M62 152 H178" stroke={STRUCTURE} strokeDasharray="2 3" />
    </>
  );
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
