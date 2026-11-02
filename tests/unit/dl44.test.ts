import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import type { OverheadSpec } from '../../src/data/specs/products';
import { inToM } from '../../src/domain/units';
import { computeLayout } from '../../src/domain/layout';
import type { OverheadLayout } from '../../src/domain/layout';
import { evaluate } from '../../src/domain/rules';
import { defaultState } from '../../src/domain/schema';

const N1 = PRODUCTS.N1 as OverheadSpec;
const tilted = (pitchDeg: number, rollDeg: number, ceilingM = 2.95) => {
  const s = defaultState('N1');
  s.room.heightM = ceilingM;
  s.mat = { ...s.mat, model: 'custom', widthM: 1.8, depthM: 1.6, heightM: 0.12, pitchDeg, rollDeg, ballOffsetM: 0 };
  return s;
};
const layout = (s: ReturnType<typeof tilted>) => computeLayout(s, PRODUCTS.N1) as OverheadLayout;

describe('surface → ceiling over the tilted measuring area (DL-44)', () => {
  it('front/back slope spreads the height over the area even with the ball on the axis', () => {
    const L = layout(tilted(8, 0));
    const sp = L.mountHeightSpanM!;
    expect(L.hittingSurfaceY).toBeCloseTo(0.12, 9); // ball on the centre line
    // published max area is 20" deep (side B), centred on the tee
    const half = inToM(N1.maxArea.sideBIn) / 2;
    expect(sp.max - sp.min).toBeCloseTo(2 * half * Math.tan((8 * Math.PI) / 180), 6);
    expect(sp.min).toBeLessThan(L.mountHeightFromSurfaceM);
    expect(sp.max).toBeGreaterThan(L.mountHeightFromSurfaceM);
    const dim = L.dimensions.find((d) => d.id === 'mount-height')!;
    expect([dim.valueM, dim.valueMaxM]).toEqual([sp.min, sp.max]);
  });

  it('fails when part of the area leaves the range although the ball is inside', () => {
    // level: 2.95 − 0.12 = 2.83 m, just above the 2.8 m minimum
    const level = evaluate(tilted(0, 0), PRODUCTS.N1).checks.find((c) => c.id === 'sensor-mount-height')!;
    expect(level.status).toBe('PASS');
    const c = evaluate(tilted(10, 0), PRODUCTS.N1).checks.find((x) => x.id === 'sensor-mount-height')!;
    expect(c.status).toBe('FAIL');
    expect(c.params!.spanLo).toBeLessThan(inToM(N1.mountHeightIn.min));
  });

  it('is absent on a level mat', () => {
    expect(layout(tilted(0, 0)).mountHeightSpanM).toBeNull();
  });
});
