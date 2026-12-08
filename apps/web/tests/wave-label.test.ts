import { describe, expect, it } from 'vitest';
import { waveLabel, waveNameIsNumbered } from '../lib/wave-label';

describe('wave labels', () => {
  it('numbers a plain wave name and keeps a name that already carries its number', () => {
    expect(waveLabel(2, 'Search')).toBe('Wave 2: Search');
    expect(waveLabel(1, 'Wave 1: Foundations')).toBe('Wave 1: Foundations');
    expect(waveLabel(3, '  wave 3 — polish')).toBe('wave 3 — polish');
    expect(waveNameIsNumbered('Wavelength tuning')).toBe(false);
  });
});
