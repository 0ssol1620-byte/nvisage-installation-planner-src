import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import type { OverheadLayout } from '../../src/domain/layout';
import { defaultState, parseSharedState, serializeState } from '../../src/domain/schema';

const plate = (rollDeg: number, pitchDeg = 0, handedness: 'right' | 'left' = 'right', ballOffsetM = 0.35) => {
  const s = defaultState('N1');
  s.handedness = handedness;
  s.mat = { ...s.mat, model: 'custom', widthM: 1.8, depthM: 1.3, heightM: 0.15, pitchDeg, rollDeg, ballOffsetM };
  return computeLayout(s, PRODUCTS.N1) as OverheadLayout;
};

describe('swing plate pivots about its centre (DL-43)', () => {
  it('side slope raises / lowers the ball and the sensor height above it changes by the same amount', () => {
    const level = plate(0);
    const up = plate(5);
    const down = plate(-5);
    const off = Math.abs(level.equipment.mat!.centerX - level.ball[0]);
    expect(off).toBeCloseTo(0.35, 9);
    // + : ball above the feet
    expect(up.hittingSurfaceY - 0.15).toBeCloseTo(off * Math.tan((5 * Math.PI) / 180), 6);
    expect(down.hittingSurfaceY).toBeLessThan(0.15);
    expect(level.mountHeightFromSurfaceM - up.mountHeightFromSurfaceM).toBeCloseTo(up.hittingSurfaceY - 0.15, 9);
  });

  it('is mirrored for left-handers and front/back slope leaves the ball on the plate centre line unchanged', () => {
    expect(plate(5, 0, 'left').hittingSurfaceY).toBeCloseTo(plate(5).hittingSurfaceY, 9);
    expect(plate(0, 8).hittingSurfaceY).toBeCloseTo(0.15, 9);
  });

  it('a ball on the plate centre keeps its height (only the feet move)', () => {
    expect(plate(6, 0, 'right', 0).hittingSurfaceY).toBeCloseTo(0.15, 9);
  });

  it('keeps the ball offset in a share link', () => {
    const s = defaultState('N1');
    s.mat = { ...s.mat, model: 'custom', ballOffsetM: 0.3, rollDeg: 4 };
    const r = parseSharedState(serializeState(s));
    expect(r.ok && r.state.mat.ballOffsetM).toBe(0.3);
  });
});
