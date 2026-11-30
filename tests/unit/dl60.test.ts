import { describe, expect, it } from 'vitest';
import { swingPose, T_IMPACT } from '../../src/domain/swing';

describe('DL-60 body motion', () => {
  const at = (t: number) => swingPose(1.75, 'driver', t);
  it('address: the trail shoulder sits lower than the lead shoulder', () => {
    const p = at(0);
    expect(p.trailShoulder[1]).toBeLessThan(p.leadShoulder[1] - 0.04);
  });
  it('the head stays behind the ball through impact while the pelvis shifts toward the target', () => {
    const a = at(0), i = at(T_IMPACT);
    expect(i.pelvis[2]).toBeLessThan(a.pelvis[2] - 0.02); // −Z = toward the target
    expect(i.head[2]).toBeGreaterThan(a.head[2] - 0.03);
  });
  it('the finish is tall: the spine rises from the address bend', () => {
    expect(at(0).spineAxis[1]).toBeLessThan(0.85);
    expect(at(1).spineAxis[1]).toBeGreaterThan(0.97);
  });
});
