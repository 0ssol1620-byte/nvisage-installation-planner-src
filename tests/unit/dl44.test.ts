import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import type { OverheadSpec } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import type { OverheadLayout } from '../../src/domain/layout';
import { evaluate } from '../../src/domain/rules';
import { defaultState } from '../../src/domain/schema';
import { inToM } from '../../src/domain/units';

const N1 = PRODUCTS.N1 as OverheadSpec;
const rad = (d: number) => (d * Math.PI) / 180;
const tilted = (pitchDeg: number, rollDeg: number, ballOffsetM = 0, ceilingM = 2.95) => {
  const s = defaultState('N1');
  s.room.heightM = ceilingM;
  s.mat = { ...s.mat, model: 'custom', widthM: 1.8, depthM: 1.6, heightM: 0.2, pitchDeg, rollDeg, ballOffsetM };
  return s;
};
const layout = (s: ReturnType<typeof tilted>) => computeLayout(s, PRODUCTS.N1) as OverheadLayout;

describe('surface → ceiling under the sensor on a tilted plate (DL-45)', () => {
  const d = inToM(N1.lensToTeeIn.value); // lens is this far toward the screen from the tee

  it('front/back slope: ceiling − (thickness + lens→tee · tan θ), exactly', () => {
    for (const p of [4, 8, -6]) {
      const L = layout(tilted(p, 0));
      expect(L.mountHeightFromSurfaceM).toBeCloseTo(2.95 - (0.2 + d * Math.tan(rad(p))), 12);
      expect(L.mountHeightAtBallM).toBeCloseTo(2.75, 12); // ball on the axis
      expect(L.dimensions.find((x) => x.id === 'mount-height')!.valueM).toBeCloseTo(L.mountHeightFromSurfaceM, 12);
    }
  });

  it('side slope: the lens is above the ball line, so it moves with the ball offset · tan φ', () => {
    const L = layout(tilted(0, 5, 0.35));
    expect(L.mountHeightFromSurfaceM).toBeCloseTo(2.95 - (0.2 + 0.35 * Math.tan(rad(5))), 12);
    expect(L.mountHeightFromSurfaceM).toBeCloseTo(L.mountHeightAtBallM, 12);
  });

  it('is checked with that value and the message names the value at the ball', () => {
    const c = evaluate(tilted(8, 0, 0, 3.05), PRODUCTS.N1).checks.find((x) => x.id === 'sensor-mount-height')!;
    const h = 3.05 - (0.2 + d * Math.tan(rad(8)));
    expect(c.value).toBeCloseTo(h, 12);
    expect(c.status).toBe(h >= inToM(N1.mountHeightIn.min) ? 'PASS' : 'FAIL');
    expect(c.params!.atBall).toBeCloseTo(2.85, 12);
  });

  it('level mat: one height everywhere', () => {
    const L = layout(tilted(0, 0));
    expect(L.mountHeightFromSurfaceM).toBeCloseTo(2.75, 12);
    expect(L.mountHeightAtBallM).toBeCloseTo(2.75, 12);
  });
});
