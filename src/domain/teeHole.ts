import type { PlannerStateV1 } from './schema';

export type TeeHole = { ballOffsetM: number; teeForwardM: number };

const mm = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Moves the tee hole on a custom mat / swing plate (DL-48). The plate stays where it is in the room; the tee,
 * and with it the golfer, the hitting zones and the sensor (installed relative to the tee), move with the hole.
 */
export function withTeeHole(s: PlannerStateV1, patch: Partial<TeeHole>): PlannerStateV1 {
  const side = s.handedness === 'right' ? 1 : -1;
  const cx = s.tee.xM - side * s.mat.ballOffsetM;
  const cz = s.tee.zM + s.mat.teeForwardM;
  const ballOffsetM = patch.ballOffsetM ?? s.mat.ballOffsetM;
  const teeForwardM = patch.teeForwardM ?? s.mat.teeForwardM;
  return {
    ...s,
    mat: { ...s.mat, ballOffsetM, teeForwardM },
    tee: { xM: mm(cx + side * ballOffsetM), zM: mm(cz - teeForwardM) },
  };
}

/** How far the tee hole may sit from the plate centre: 10 cm inside the edge, within the input limits. */
export function teeHoleLimits(widthM: number, depthM: number, lim: { side: number; fwd: number }): { side: number; fwd: number } {
  return { side: Math.max(0, Math.min(lim.side, widthM / 2 - 0.1)), fwd: Math.max(0, Math.min(lim.fwd, depthM / 2 - 0.1)) };
}
