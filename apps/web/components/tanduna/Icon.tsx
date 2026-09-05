/**
 * Small stroke icons on a 16px grid, drawn for this interface. Decorative by
 * default: every icon sits next to a visible label or inside a control that has
 * its own accessible name, so the SVG is hidden from assistive technology.
 */
export type IconName =
  | 'home'
  | 'inbox'
  | 'search'
  | 'compose'
  | 'hash'
  | 'chevron-down'
  | 'chevron-right'
  | 'folder'
  | 'list'
  | 'circle-dot'
  | 'check'
  | 'users'
  | 'pull'
  | 'tag'
  | 'box'
  | 'coins'
  | 'menu'
  | 'arrow-right'
  | 'vote'
  | 'runner'
  | 'plus'
  | 'compass'
  | 'flag'
  | 'external'
  | 'bolt'
  | 'sparkle'
  | 'clock'
  | 'chat'
  | 'info';

const PATHS: Record<IconName, string> = {
  home: 'M2.5 7.5 8 3l5.5 4.5V13a1 1 0 0 1-1 1H9.5v-3.5h-3V14H3.5a1 1 0 0 1-1-1z',
  inbox:
    'M2.5 9.5h3l1 1.5h3l1-1.5h3M2.5 9.5V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v5M2.5 9.5v3a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.3 10.3l3.2 3.2',
  compose: 'M8 3H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8M12.5 2.5l1 1L8 9H7V8z',
  hash: 'M6.5 2.5 5 13.5M11 2.5 9.5 13.5M2.5 6h11M2 10h11',
  'chevron-down': 'M4 6.5 8 10.5 12 6.5',
  'chevron-right': 'M6 4l4 4-4 4',
  folder: 'M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z',
  list: 'M5.5 4.5h8M5.5 8h8M5.5 11.5h8M2.5 4.5h.01M2.5 8h.01M2.5 11.5h.01',
  'circle-dot': 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  check: 'M3 8.5 6.5 12 13 4.5',
  users: 'M6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5a4.5 4.5 0 0 1 9 0M10.5 3.2a2.5 2.5 0 0 1 0 4.6M12 9.3a4.5 4.5 0 0 1 2.5 4.2',
  pull: 'M4.5 5.5v8M4.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11.5 10.5v3M11.5 13.5a1.5 1.5 0 1 0 0-3M11.5 10.5V6a2 2 0 0 0-2-2H7.5M9 2.5 7.5 4 9 5.5',
  tag: 'M2.5 8.5V3.5a1 1 0 0 1 1-1h5l5 5-5 5zM5.5 5.5h.01',
  box: 'M8 2.5l5.5 3v5l-5.5 3-5.5-3v-5zM8 8.5l5.5-3M8 8.5v5M8 8.5 2.5 5.5',
  coins:
    'M8 6.5c3 0 5.5-.9 5.5-2s-2.5-2-5.5-2-5.5.9-5.5 2 2.5 2 5.5 2zM2.5 4.5V8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V4.5M2.5 8v3.5c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V8',
  menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11',
  'arrow-right': 'M3 8h10M9 4l4 4-4 4',
  vote: 'M5.5 7.5 7.5 9.5l3.5-4M3.5 10.5h9l1 3h-11zM4.5 10.5v-7a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v7',
  runner: 'M2.5 3.5h11v7h-11zM6 13.5h4M8 10.5v3',
  plus: 'M8 3v10M3 8h10',
  compass: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM10.5 5.5 9 9l-3.5 1.5L7 7z',
  flag: 'M3.5 13.5v-11M3.5 3h8l-2 3 2 3h-8',
  external: 'M6.5 3.5h-3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3M9.5 2.5h4v4M13.5 2.5 7.5 8.5',
  bolt: 'M9 2 3.5 9h4l-.5 5L12.5 7h-4z',
  sparkle: 'M8 2v3M8 11v3M2 8h3M11 8h3M4.5 4.5 6 6M10 10l1.5 1.5M11.5 4.5 10 6M6 10l-1.5 1.5',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 5v3l2 1.5',
  chat: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5v3.5M8 5.2h.01',
};

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
