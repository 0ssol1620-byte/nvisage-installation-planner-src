import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import { evaluate } from '../../src/domain/rules';
import { defaultState } from '../../src/domain/schema';
import { inToM } from '../../src/domain/units';
import { en } from '../../src/i18n/en';

const find = (s: ReturnType<typeof defaultState>, id: string) => evaluate(s, PRODUCTS[s.product]).checks.find((c) => c.id === id);

describe('DL-68 mount height review', () => {
  it('10 ft ceiling over a 1.75 in mat (0.14 in over the N2 maximum) is a CAUTION, not a FAIL', () => {
    const s = defaultState('N2');
    s.mat = { ...s.mat, model: 'custom', heightM: inToM(1.75) };
    s.room.heightM = inToM(120);
    const c = find(s, 'sensor-mount-height')!;
    expect(c.status).toBe('CAUTION');
    expect(Number(c.params!.above)).toBeCloseTo(inToM(0.14), 4);
    // the floor-based figure is reported alongside the hitting-surface one
    expect(Number(c.params!.floor)).toBeCloseTo(inToM(120), 3);
    const msg = (en['check.mountHeight.caution'] as (p: Record<string, unknown>, f: { len: (m: number) => string }) => string)(c.params!, { len: (m) => `${(m / 0.0254).toFixed(2)}"` });
    expect(msg).toContain('Measured from the floor: 120.00"');
    expect(msg).toContain('confirm with NVISAGE');
  });
  it('a sensor hung below the ceiling carries a CAUTION to confirm the mount with NVISAGE', () => {
    const s = defaultState('N2');
    expect(find(s, 'sensor-drop-mount')).toBeUndefined();
    s.sensor.mountDropM = 0.1;
    expect(find(s, 'sensor-drop-mount')?.status).toBe('CAUTION');
  });
});

import { parseSharedState, serializeState } from '../../src/domain/schema';

describe('DL-68 share link carries the exact view', () => {
  it('layers, 2D plan, swing frame and 3D camera round-trip; the live URL sync writes none of the extras', () => {
    const s = defaultState('N2');
    s.view.layers.labels = false;
    s.view.layers.beam = false;
    const r = parseSharedState(serializeState(s, { plan2d: true, swingT: 0.66, cam: [1.23456, 2, 3, 0, 1, 2] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.view.layers).toEqual(s.view.layers);
    expect(r.view).toEqual({ plan2d: true, swingT: 0.66, cam: [1.235, 2, 3, 0, 1, 2] });
    const plain = parseSharedState(serializeState(s));
    expect(plain.ok && plain.view).toEqual({});
  });
});
