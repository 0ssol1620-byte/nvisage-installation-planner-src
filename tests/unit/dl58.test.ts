import { describe, expect, it } from 'vitest';
import { usePlanner } from '../../src/store/plannerStore';
import { defaultState } from '../../src/domain/schema';
import { swingPose, T_IMPACT, T_TOP } from '../../src/domain/swing';

describe('DL-58', () => {
  it('Reset puts every input back to the defaults in one undo step, keeping the product; units go back to ft/in (DL-67)', () => {
    const st = usePlanner.getState();
    st.setProduct('N2');
    st.setUnits('metric');
    st.setRoom({ widthM: 5.2, heightM: 3.1 });
    usePlanner.getState().resetAll();
    const s = usePlanner.getState().state;
    const d = defaultState('N2');
    expect(s.product).toBe('N2');
    expect(s.displayUnits).toBe('imperial');
    expect(s.room).toEqual(d.room);
    expect(s.tee).toEqual(d.tee);
    usePlanner.getState().undo();
    expect(usePlanner.getState().state.room.widthM).toBe(5.2);
  });

  it('the face keeps to the address line (eyes on the ball) through impact, then follows the shoulders', () => {
    for (const t of [0, T_TOP, T_IMPACT, T_IMPACT + 0.04]) expect(swingPose(1.75, 'driver', t).gazeLine).toEqual([0, 0, -1]);
    const fin = swingPose(1.75, 'driver', 1);
    const sh = fin.leadShoulder.map((v, i) => v - fin.trailShoulder[i]!);
    const n = Math.hypot(...sh);
    fin.gazeLine.forEach((v, i) => expect(v).toBeCloseTo(sh[i]! / n, 6));
  });
});
