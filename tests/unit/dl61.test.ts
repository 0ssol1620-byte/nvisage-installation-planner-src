import { describe, expect, it } from 'vitest';
import { bodyOf, clubAt, swingPose, T_FINISH, T_REST } from '../../src/domain/swing';

describe('DL-61 relaxed finish', () => {
  for (const club of ['driver', 'iron7', 'wedge'] as const) {
    it(`${club}: the hands end high beside the head, clear of the face, with the club hanging behind the back`, () => {
      const p = swingPose(1.75, club, 1);
      const B = bodyOf(1.75);
      const d = Math.hypot(...p.leadHand.map((v, i) => v - p.head[i]!));
      expect(d).toBeGreaterThan(B.headR + 0.04);
      expect(p.clubHead[2]).toBeGreaterThan(p.leadHand[2] + 0.3); // +Z = behind a golfer who faces the target (DL-64: hands beside the head, the trail arm in front of the face)
      expect(p.leadHand[1]).toBeGreaterThan(p.leadShoulder[1]);
      expect(p.clubHead[1]).toBeLessThan(p.leadHand[1]); // club hangs down behind the shoulders
    });
  }
  it('the club peaks before it falls into the finish (the peak is unchanged)', () => {
    const peak = clubAt(1.75, 'driver', T_FINISH).head[1];
    expect(clubAt(1.75, 'driver', T_REST).head[1]).toBeLessThan(peak);
  });
});
