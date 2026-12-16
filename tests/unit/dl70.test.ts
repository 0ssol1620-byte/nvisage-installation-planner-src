import { describe, expect, it } from 'vitest';
import { OFFERED_FAMILIES, enclosureById } from '../../src/data/carls';
import { keepOffered, selectEnclosure } from '../../src/domain/packages';
import { defaultState } from '../../src/domain/schema';

describe('DL-70: DIY enclosures only', () => {
  it('offers the DIY family only', () => {
    expect(OFFERED_FAMILIES).toEqual(['DIY']);
  });
  it('a PRO or Curved plan (old share link) falls back to a DIY size', () => {
    for (const id of ['PRO-10 x 13', 'CURVED-9 x 14']) {
      const s = keepOffered(selectEnclosure(defaultState('N1'), id));
      const e = enclosureById(s.enclosure.model)!;
      expect(e.family).toBe('DIY');
      expect(e.depthsIn).toContain(s.enclosure.depthIn);
    }
  });
  it('leaves DIY plans untouched; a plan without an enclosure gets a DIY size (DL-71)', () => {
    const s = defaultState('N1');
    expect(keepOffered(s)).toBe(s);
    const none = keepOffered(selectEnclosure(s, 'none'));
    expect(enclosureById(none.enclosure.model)!.family).toBe('DIY');
  });
});
