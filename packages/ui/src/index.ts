export const tokens = {
  bgCanvas: '#0b0f14',
  bgRail: '#0f141b',
  bgSidebar: '#131922',
  bgSurface: '#171e28',
  bgElevated: '#1d2632',
  accent: '#7b6df6',
  cyan: '#38bdf8',
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
