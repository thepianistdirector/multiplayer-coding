/** A wave name that already starts with its own number, such as "Wave 2: Search" or "wave 3 — polish". */
const NUMBERED_WAVE = /^\s*wave\s*\d+\b/i;

export function waveNameIsNumbered(name: string): boolean {
  return NUMBERED_WAVE.test(name);
}

/** "Wave N: name", unless the saved name already carries a wave number, which is then shown as saved. */
export function waveLabel(position: number, name: string): string {
  return waveNameIsNumbered(name) ? name.trim() : `Wave ${position}: ${name}`;
}
