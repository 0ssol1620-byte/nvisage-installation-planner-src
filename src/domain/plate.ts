/**
 * 3D swing plate: the body stands on the floor and only its top (the hitting surface) tilts, about the
 * ball. The hitting surface height at the ball stays as entered; a corner of the top can not go lower than
 * PLATE_MIN_EDGE_M above the floor (owner feedback 2026-11-02: the plate must not sink into the floor).
 */
import type { Vec3 } from './layout';
import type { GolferFrame } from './swing';
import { toWorld } from './swing';

export const PLATE_MIN_EDGE_M = 0.03;

/** World offset of a point on the plate top (offset from the ball, untilted) after the tilt. */
export function tiltOffset(v: Vec3, f: GolferFrame): Vec3 {
  const m = f.handed === 'right' ? 1 : -1;
  return toWorld([m * v[0], v[1], v[2]], { ...f, origin: [0, 0, 0] });
}

export type PlateTop = {
  /** top corners in world: the order follows (−x,−z), (+x,−z), (+x,+z), (−x,+z) of the untilted plate */
  corners: [Vec3, Vec3, Vec3, Vec3];
  /** lowest top corner (floor = 0) */
  lowM: number;
  lowAt: Vec3;
};

/** Tilted top of a plate centred at (cx, cz), w × d, whose surface at the ball (tx, surfaceY, tz) is fixed. */
export function plateTop(cx: number, cz: number, w: number, d: number, tee: Vec3, f: GolferFrame): PlateTop {
  const [tx, ty, tz] = tee;
  const pts = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sz]) => {
    const o = tiltOffset([cx + (sx * w) / 2 - tx, 0, cz + (sz * d) / 2 - tz], f);
    return [tx + o[0], ty + o[1], tz + o[2]] as Vec3;
  }) as PlateTop['corners'];
  const low = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { corners: pts, lowM: low[1], lowAt: low };
}
