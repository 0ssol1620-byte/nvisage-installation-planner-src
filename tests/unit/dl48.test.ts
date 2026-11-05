import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import type { OverheadSpec } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import type { OverheadLayout } from '../../src/domain/layout';
import { parseSharedState, serializeState } from '../../src/domain/schema';
import { defaultState } from '../../src/domain/schema';
import { withTeeHole } from '../../src/domain/teeHole';
import { inToM } from '../../src/domain/units';

const N1 = PRODUCTS.N1 as OverheadSpec;
const rad = (d: number) => (d * Math.PI) / 180;
const plate = (handedness: 'right' | 'left' = 'right') => {
  const s = defaultState('N1');
  s.room.heightM = 2.95;
  s.handedness = handedness;
  s.mat = { ...s.mat, model: 'custom', widthM: 1.8, depthM: 1.6, heightM: 0.2 };
  return s;
};
const layout = (s: ReturnType<typeof plate>) => computeLayout(s, PRODUCTS.N1) as OverheadLayout;

describe('tee hole on a custom plate (DL-48)', () => {
  it('defaults to the plate centre', () => {
    const s = plate();
    expect(s.mat.ballOffsetM).toBe(0);
    expect(s.mat.teeForwardM).toBe(0);
    const m = layout(s).equipment.mat!;
    expect([m.centerX, m.centerZ]).toEqual([s.tee.xM, s.tee.zM]);
  });

  for (const hand of ['right', 'left'] as const) {
    it(`moving the hole keeps the plate in place; the tee and sensor follow (${hand}-handed)`, () => {
      const s = plate(hand);
      const before = layout(s).equipment.mat!;
      const n = withTeeHole(s, { ballOffsetM: 0.3, teeForwardM: 0.2 });
      const L = layout(n);
      const after = L.equipment.mat!;
      expect(after.centerX).toBeCloseTo(before.centerX, 9);
      expect(after.centerZ).toBeCloseTo(before.centerZ, 9);
      const side = hand === 'right' ? 1 : -1;
      expect(L.ball[0]).toBeCloseTo(before.centerX + side * 0.3, 9);
      expect(L.ball[2]).toBeCloseTo(before.centerZ - 0.2, 9);
      // the sensor is installed relative to the tee: on the ball line, lens→tee toward the screen
      expect(L.lensFloorPoint[0]).toBeCloseTo(L.ball[0], 9);
      expect(L.lensFloorPoint[2]).toBeCloseTo(L.ball[2] - inToM(N1.lensToTeeIn.value), 9);
    });
  }

  it('the installation height under the sensor uses both hole offsets on a tilted plate', () => {
    const d = inToM(N1.lensToTeeIn.value);
    const s = withTeeHole({ ...plate(), mat: { ...plate().mat, pitchDeg: 6, rollDeg: 4 } }, { ballOffsetM: 0.25, teeForwardM: 0.15 });
    const L = layout(s);
    expect(L.mountHeightFromSurfaceM).toBeCloseTo(2.95 - (0.2 + (d + 0.15) * Math.tan(rad(6)) + 0.25 * Math.tan(rad(4))), 3);
  });

  it('survives a share link', () => {
    const s = withTeeHole(plate(), { ballOffsetM: -0.12, teeForwardM: 0.34 });
    const r = parseSharedState(serializeState(s));
    expect(r.ok && [r.state.mat.ballOffsetM, r.state.mat.teeForwardM]).toEqual([-0.12, 0.34]);
  });
});
