import { describe, expect, it } from 'vitest';
import { swingPose } from '../../src/domain/swing';

type V = readonly number[];
const sub = (a: V, b: V) => a.map((x, i) => x - b[i]!);
const dot = (a: V, b: V) => a.reduce((s, x, i) => s + x * b[i]!, 0);
const nrm = (a: V) => { const l = Math.hypot(...a); return a.map((x) => x / l); };

describe('DL-59', () => {
  it('the hands stay in front of the chest in the takeaway (the shoulders turn with them)', () => {
    const side = (t: number) => {
      const p = swingPose(1.75, 'driver', t);
      const s = nrm(sub(p.leadShoulder, p.trailShoulder));
      const mid = p.leadShoulder.map((x, i) => (x + p.trailShoulder[i]!) / 2);
      return dot(sub(p.leadHand, mid), s);
    };
    const s0 = side(0);
    for (let t = 0.1; t <= 0.3; t += 0.02) expect(Math.abs(side(t) - s0)).toBeLessThan(0.15);
  });
});
