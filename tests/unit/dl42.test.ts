import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import { PLATE_MIN_EDGE_M } from '../../src/domain/plate';
import { evaluate } from '../../src/domain/rules';
import { defaultState } from '../../src/domain/schema';

const plate = (pitchDeg: number, rollDeg: number, heightM = 0.15) => {
  const s = defaultState('N2');
  s.mat = { ...s.mat, model: 'custom', widthM: 1.8, depthM: 1.3, heightM, pitchDeg, rollDeg };
  return s;
};
const check = (s: ReturnType<typeof defaultState>) => evaluate(s, PRODUCTS[s.product]).checks.find((c) => c.id === 'plate-floor');

describe('tilted swing plate stays on the floor (DL-42)', () => {
  it('keeps the hitting surface at the ball and tilts the top corners about it', () => {
    const L = computeLayout(plate(8, 0), PRODUCTS.N2);
    const top = L.plateTop!;
    expect(L.hittingSurfaceY).toBeCloseTo(0.15, 9);
    const ys = top.corners.map((c) => c[1]);
    expect(Math.max(...ys)).toBeGreaterThan(0.15);
    expect(Math.min(...ys)).toBeLessThan(0.15);
    expect(top.lowM).toBe(Math.min(...ys));
  });

  it('passes while the lowest corner is above the minimum edge, fails when the plate is too thin', () => {
    expect(check(plate(4, 0))?.status).toBe('PASS');
    const thin = check(plate(10, 8, 0.1))!;
    expect(thin.status).toBe('FAIL');
    // the suggested thickness brings the lowest corner back to the minimum edge
    const fixed = computeLayout(plate(10, 8, Number(thin.params!.need)), PRODUCTS.N2).plateTop!;
    expect(fixed.lowM).toBeCloseTo(PLATE_MIN_EDGE_M, 6);
  });

  it('has no plate check when the mat is level', () => {
    expect(computeLayout(plate(0, 0), PRODUCTS.N2).plateTop).toBeNull();
    expect(check(plate(0, 0))).toBeUndefined();
  });
});

describe('game picture follows the projector (DL-42)', () => {
  it('a farther projector makes a larger picture that spills off the screen', () => {
    const s = defaultState('N1');
    const at = (distanceM: number) => {
      s.projector = { ...s.projector, placement: 'manual', distanceM, xM: 0, lensYM: 2.6 };
      return evaluate(s, PRODUCTS.N1).checks.find((c) => c.id === 'projector-image')!;
    };
    const near = at(2.6);
    const far = at(4.8);
    expect(Number(far.params!.w)).toBeGreaterThan(Number(near.params!.w));
    expect(near.messageKey).toBe('check.projectorImage.small');
    expect(far.messageKey).toBe('check.projectorImage.spill');
  });
});
