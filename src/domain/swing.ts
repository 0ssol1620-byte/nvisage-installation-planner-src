/**
 * Golfer + club swing model (blueprint §9.4 "Level 1 estimator").
 *
 * ESTIMATE ONLY — a kinematic one-plane swing driven by body proportions, not motion capture.
 * Every check built on it is labelled `modeled_estimate` and the UI tells the user to verify
 * clearances with slow practice swings.
 *
 * Local frame (right-handed golfer): origin = ball on the hitting surface, +Y up,
 * the golfer stands on −X and faces +X, the target is −Z (toward the screen).
 * Left-handed golfers are the mirror image in X (see `toWorld`).
 */
import type { Vec3 } from './layout';
import { inToM } from './units';

export type ClubId = 'driver' | 'iron7' | 'wedge';
export const CLUB_ORDER: ClubId[] = ['driver', 'iron7', 'wedge'];

type ClubModel = {
  /** Standard men's lengths (USGA measurement convention). */
  lengthM: number;
  /** Address forward bend of the spine (deg). */
  spineDeg: number;
  /** Spine tilt away from the target at address and at impact (deg). */
  addressTiltDeg: number;
  impactTiltDeg: number;
  stanceRatio: number;
  /** Ball forward of stance centre, × height (driver off the lead heel). */
  ballForwardRatio: number;
  /** Chest turn at the top (deg); the pelvis turns half as far. */
  topTurnDeg: number;
  /** Shaft direction at the top (driver at parallel, shorter clubs short of it). */
  topShaft: Vec3;
  /** Hands ahead of the address position at impact, toward the target (m at 1.75 m). */
  handsLeadM: number;
  head: { w: number; h: number; d: number };
};

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};

export const CLUBS: Record<ClubId, ClubModel> = {
  driver: {
    lengthM: inToM(45.5), spineDeg: 34, addressTiltDeg: 14, impactTiltDeg: 24, stanceRatio: 0.3, ballForwardRatio: 0.07,
    topTurnDeg: 92, topShaft: unit([-0.15, 0.12, -1]), handsLeadM: 0, head: { w: 0.115, h: 0.06, d: 0.11 },
  },
  iron7: {
    lengthM: inToM(37), spineDeg: 39, addressTiltDeg: 10, impactTiltDeg: 20, stanceRatio: 0.24, ballForwardRatio: 0.015,
    topTurnDeg: 88, topShaft: unit([-0.2, 0.5, -0.85]), handsLeadM: 0.05, head: { w: 0.075, h: 0.045, d: 0.02 },
  },
  wedge: {
    lengthM: inToM(35.25), spineDeg: 42, addressTiltDeg: 8, impactTiltDeg: 18, stanceRatio: 0.19, ballForwardRatio: 0,
    topTurnDeg: 80, topShaft: unit([-0.25, 0.72, -0.65]), handsLeadM: 0.06, head: { w: 0.075, h: 0.05, d: 0.02 },
  },
};

/** Segment lengths as fractions of stature (Drillis & Contini anthropometry). */
export function bodyOf(h: number) {
  return {
    h,
    ankleY: 0.039 * h,
    hipY: 0.53 * h,
    spine: 0.288 * h,
    neck: 0.052 * h,
    headR: 0.062 * h,
    shoulderHalf: 0.112 * h,
    hipHalf: 0.058 * h,
    upperArm: 0.186 * h,
    forearm: 0.146 * h,
    hand: 0.045 * h,
    thigh: 0.245 * h,
    shank: 0.246 * h,
    footLen: 0.152 * h,
  };
}

export type SwingPose = {
  pelvis: Vec3; chest: Vec3; neck: Vec3; head: Vec3;
  leadShoulder: Vec3; trailShoulder: Vec3; leadElbow: Vec3; trailElbow: Vec3; leadHand: Vec3; trailHand: Vec3;
  leadHip: Vec3; trailHip: Vec3; leadKnee: Vec3; trailKnee: Vec3; leadAnkle: Vec3; trailAnkle: Vec3; leadToe: Vec3; trailToe: Vec3;
  gripEnd: Vec3; clubHead: Vec3; shaftDir: Vec3; faceDir: Vec3;
  /** Shoulder turn (rad, + = toward target) — used to orient the chest. */
  shoulderTurn: number; hipTurn: number; spineAxis: Vec3;
  /** Left-right line of the face: the address line (eyes on the ball) until after impact, then the shoulders. */
  gazeLine: Vec3;
};

// timeline (normalised 0..1)
export const T_TAKEAWAY = 0.1;
export const T_TOP = 0.52;
export const T_IMPACT = 0.66;
export const T_FINISH = 0.84;
/** The club has fallen from its follow-through peak into the relaxed finish (DL-61). */
export const T_REST = 0.97;

// ---------------------------------------------------------------- tiny vector helpers
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
const rad = (d: number) => (d * Math.PI) / 180;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};

function rotate(v: Vec3, axis: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
}

/** Two-bone IK: returns the middle joint. Out-of-reach targets straighten the limb. */
function ik(root: Vec3, target: Vec3, l1: number, l2: number, pole: Vec3): Vec3 {
  const d = sub(target, root);
  const dist = Math.min(len(d), l1 + l2 - 1e-6);
  const dir = norm(d);
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = norm(sub(pole, mul(dir, dot(pole, dir))));
  return add(add(root, mul(dir, a)), mul(p, hgt));
}

// ---------------------------------------------------------------- tour-average kinematics (DL-62)
//
// The swing is keyed at the P1–P10 positions of the P-system (address, shaft parallel, lead arm parallel, top,
// lead arm parallel, shaft parallel, impact, shaft parallel, trail arm parallel, finish) with segment angles
// typical of published 3D motion-capture studies of tour players: pelvis ≈ 45° / thorax ≈ 90° turned at the top,
// pelvis ≈ 40° / thorax ≈ 25° open at impact, the spine tilted away from the target into impact, and a tall
// finish with the chest facing the target. The lead arm is keyed in the chest frame and always has the arm's
// own length (shoulder → hands), so the arms stay in front of the chest; address and impact are solved so the
// club head sits on the ball. The club path used by the clearance checks is the one the figure swings.

const P = { P1: 0.1, P2: 0.25, P3: 0.38, P4: 0.52, P5: 0.585, P6: 0.625, P7: 0.66, P8: 0.705, P9: 0.755, P95: 0.8, P10: 0.84, R: 0.97 };

type Keys = [number, number[]][];

/** Damped Catmull-Rom (Hermite) through keyed values; holds the end values outside the keys. */
function herm(keys: Keys, t: number): number[] {
  const n = keys.length;
  if (t <= keys[0]![0]) return keys[0]![1];
  if (t >= keys[n - 1]![0]) return keys[n - 1]![1];
  let i = 0;
  while (t > keys[i + 1]![0]) i++;
  const [t0, v0] = keys[i]!;
  const [t1, v1] = keys[i + 1]!;
  const tan = (j: number) => {
    if (j <= 0 || j >= n - 1) return v0.map(() => 0);
    const [ta, va] = keys[j - 1]!;
    const [tb, vb] = keys[j + 1]!;
    return va.map((a, q) => ((vb[q]! - a) / (tb - ta)) * 0.5);
  };
  const m0 = tan(i);
  const m1 = tan(i + 1);
  const h = t1 - t0;
  const u = (t - t0) / h;
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
  const h10 = u ** 3 - 2 * u ** 2 + u;
  const h01 = -2 * u ** 3 + 3 * u ** 2;
  const h11 = u ** 3 - u ** 2;
  return v0.map((a, q) => h00 * a + h10 * h * m0[q]! + h01 * v1[q]! + h11 * h * m1[q]!);
}
/** Monotone cubic (Fritsch–Carlson): smooth, no overshoot past the keys (holds the ends outside them). */
function mono(keys: [number, number][], t: number): number {
  const n = keys.length;
  if (t <= keys[0]![0]) return keys[0]![1];
  if (t >= keys[n - 1]![0]) return keys[n - 1]![1];
  const d = keys.slice(1).map(([tb, vb], i) => (vb - keys[i]![1]) / (tb - keys[i]![0]));
  const m = keys.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = d[i - 1]!, b = d[i]!;
    if (a * b <= 0) return 0;
    const ha = keys[i]![0] - keys[i - 1]![0], hb = keys[i + 1]![0] - keys[i]![0];
    return (3 * (ha + hb)) / ((2 * hb + ha) / a + (hb + 2 * ha) / b);
  });
  let i = 0;
  while (t > keys[i + 1]![0]) i++;
  const [t0, v0] = keys[i]!;
  const [t1, v1] = keys[i + 1]!;
  const h = t1 - t0;
  const u = (t - t0) / h;
  return (2 * u ** 3 - 3 * u ** 2 + 1) * v0 + (u ** 3 - 2 * u ** 2 + u) * h * m[i]! + (-2 * u ** 3 + 3 * u ** 2) * v1 + (u ** 3 - u ** 2) * h * m[i + 1]!;
}
const herm1 = (keys: [number, number][], t: number) => herm(keys.map(([a, b]) => [a, [b]] as [number, number[]]), t)[0]!;

/** Chest frame: forward (toward the ball at address), up the spine, toward the lead side. */
type Frame = { F: Vec3; U: Vec3; Ld: Vec3 };
function chestFrame(bendDeg: number, tiltDeg: number, turnDeg: number): Frame {
  // turn about the spine, then the forward bend toward the ball (+X), then the side tilt away from the target (+Z)
  const r = rad(turnDeg);
  const b = rad(bendDeg);
  const tl = rad(tiltDeg);
  const bendTilt = (v: Vec3): Vec3 => {
    const x = v[0] * Math.cos(b) + v[1] * Math.sin(b);
    const y = -v[0] * Math.sin(b) + v[1] * Math.cos(b);
    return [x, y * Math.cos(tl) - v[2] * Math.sin(tl), y * Math.sin(tl) + v[2] * Math.cos(tl)];
  };
  const turn = (v: Vec3): Vec3 => [v[0] * Math.cos(r) + v[2] * Math.sin(r), v[1], -v[0] * Math.sin(r) + v[2] * Math.cos(r)];
  return { F: bendTilt(turn([1, 0, 0])), U: bendTilt(turn([0, 1, 0])), Ld: bendTilt(turn([0, 0, -1])) };
}
const fromChest = (fr: Frame, a: number[]): Vec3 => add(add(mul(fr.F, a[0]!), mul(fr.U, a[1]!)), mul(fr.Ld, a[2]!));
const toChest = (fr: Frame, v: Vec3): number[] => [dot(v, fr.F), dot(v, fr.U), dot(v, fr.Ld)];

type Setup = {
  B: ReturnType<typeof bodyOf>;
  club: ClubModel;
  k: number;
  arm: number; // shoulder → hands, straight
  shaft: number; // hands → club head centre
  pelvis0: Vec3;
  ankles: { lead: Vec3; trail: Vec3 };
  keys: {
    turn: [number, number][]; hip: [number, number][]; bend: [number, number][]; tilt: [number, number][];
    shift: Keys; arm: Keys; reach: [number, number][]; shaftDir: Keys;
    /** club head on the swing plane: in-plane angle of the shaft and the head's distance off the plane */
    phi: [number, number][]; off: [number, number][];
  };
  e2: Vec3;
  /** swing plane at address: through the ball, along the shaft (e1) and the target line (e2) */
  plane: { O: Vec3; e1: Vec3; e2: Vec3; N: Vec3 };
};

const setupCache = new Map<string, Setup>();

/** Hands on both spheres |H − shoulder| = r1 and |H − ball| = r2, nearest to the wanted point. */
function handsOnSpheres(sh: Vec3, r1: number, ball: Vec3, r2: number, want: Vec3): Vec3 {
  const d = sub(ball, sh);
  const L = len(d);
  const n = norm(d);
  const a = Math.min(r1, Math.max(-r1, (L * L + r1 * r1 - r2 * r2) / (2 * L)));
  const rho = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const c = add(sh, mul(n, a));
  const w = sub(want, c);
  const perp = norm(sub(w, mul(n, dot(w, n))));
  return add(c, mul(perp, rho));
}

function setupOf(heightM: number, clubId: ClubId): Setup {
  const key = `${heightM.toFixed(3)}|${clubId}`;
  const hit = setupCache.get(key);
  if (hit) return hit;
  const B = bodyOf(heightM);
  const club = CLUBS[clubId];
  const k = B.h / 1.75;
  const arm = B.upperArm + B.forearm + B.hand * 0.5;
  const shaft = club.lengthM - 0.1;
  const ball: Vec3 = [0, 0.02, 0];
  const b0 = club.spineDeg;
  const t0 = club.addressTiltDeg;
  const ti = club.impactTiltDeg;
  const top = club.topTurnDeg;

  // segment angles (deg; turn + = toward the target), keyed at P1–P10 and the relaxed finish
  const turn: [number, number][] = [[P.P1, 0], [P.P2, -42], [P.P3, -74], [P.P4, -top], [P.P5, -70], [P.P6, -34], [P.P7, 24], [P.P8, 58], [P.P9, 86], [P.P95, 102], [P.P10, 112], [P.R, 112]];
  const hip: [number, number][] = [[P.P1, 0], [P.P2, -14], [P.P3, -30], [P.P4, -top / 2], [P.P5, -26], [P.P6, 6], [P.P7, 40], [P.P8, 58], [P.P9, 74], [P.P95, 84], [P.P10, 90], [P.R, 90]];
  const bend: [number, number][] = [[P.P1, b0], [P.P3, b0 - 1], [P.P4, b0 - 3], [P.P5, b0 - 3], [P.P6, b0 - 5], [P.P7, b0 - 7], [P.P8, b0 - 12], [P.P9, b0 - 20], [P.P95, 12], [P.P10, 5], [P.R, 4]];
  const tilt: [number, number][] = [[P.P1, t0], [P.P3, t0 - 3], [P.P4, t0 - 6], [P.P5, t0 - 2], [P.P6, ti - 6], [P.P7, ti], [P.P8, ti - 3], [P.P9, ti - 10], [P.P95, 8], [P.P10, 5], [P.R, 4]];
  // pelvis: a little away from the target going back, then toward it and up through the ball (× height / 1.75 m)
  const shift: Keys = [[P.P1, [0, 0, 0]], [P.P4, [0, 0, 0.02]], [P.P6, [0, -0.005, -0.06]], [P.P7, [-0.005, 0, -0.09]], [P.P8, [-0.01, 0.01, -0.11]], [P.P10, [-0.03, 0.035, -0.14]], [P.R, [-0.03, 0.035, -0.14]]];

  // address: knees flexed, pelvis set back from the ball so the club head rests on it
  const stance = club.stanceRatio * B.h;
  const stanceZ = club.ballForwardRatio * B.h; // stance centre behind the ball (+Z = away from the target)
  const hipY = B.hipY - 0.03 * B.h;
  const shoulders = (pelvis: Vec3, fr: Frame) => {
    const C = add(pelvis, mul(fr.U, B.spine));
    return { C, ls: add(C, mul(fr.Ld, B.shoulderHalf)) };
  };
  const f1 = chestFrame(b0, t0, 0);
  const a1 = [0.6, -0.76, -0.34];
  const r1 = 0.97;
  const p1 = shoulders([0, hipY, stanceZ * 0.6], f1);
  const h0 = add(p1.ls, mul(norm(fromChest(f1, a1)), r1 * arm)); // hands with the pelvis at x = 0
  const dy = h0[1] - ball[1];
  const dz = h0[2] - ball[2];
  const hx = -Math.sqrt(Math.max(0.01, shaft * shaft - dy * dy - dz * dz));
  const pelvis0: Vec3 = [hx - h0[0], hipY, stanceZ * 0.6];
  const H1 = add(h0, [pelvis0[0], 0, 0]);
  const s1 = norm(sub(ball, H1));
  const ankleX = pelvis0[0] + 0.02 * B.h;
  const ankles = { lead: [ankleX, B.ankleY, stanceZ - stance / 2] as Vec3, trail: [ankleX, B.ankleY, stanceZ + stance / 2] as Vec3 };

  // impact: hands slightly ahead of the ball (more with the irons), the arm at its address length
  // (the arms are fully extended here; if the shoulders are still out of reach the body drops toward the ball, as
  // golfers do into impact)
  const r7 = 0.99;
  const f7 = chestFrame(herm1(bend, P.P7), ti, herm1(turn, P.P7));
  let sh7 = mul(herm(shift, P.P7) as Vec3, k);
  const far = len(sub(ball, shoulders(add(pelvis0, sh7), f7).ls)) - (r7 * arm + shaft) * 0.995;
  if (far > 0) sh7 = add(sh7, [far * 0.55, -far * 0.85, 0]);
  shift[shift.findIndex(([t]) => t === P.P7)] = [P.P7, mul(sh7, 1 / k)];
  const p7 = shoulders(add(pelvis0, sh7), f7);
  const H7 = handsOnSpheres(p7.ls, r7 * arm, ball, shaft, add(H1, [0.01 * k, 0.01 * k, -club.handsLeadM * k]));
  const a7 = toChest(f7, norm(sub(H7, p7.ls)));
  const s7 = norm(sub(ball, H7));

  // lead arm in the chest frame (forward, up, lead side) and its reach (× straight-arm length)
  const armKeys: Keys = [
    [P.P1, a1], [P.P2, [0.66, -0.66, -0.36]], [P.P3, [0.62, -0.12, -0.78]], [P.P4, [0.52, 0.3, -0.8]], [P.P5, [0.66, -0.1, -0.74]],
    [P.P6, [0.76, -0.5, -0.42]], [P.P7, a7], [P.P8, [0.72, -0.6, -0.36]], [P.P9, [0.72, -0.25, -0.2]], [P.P95, [0.35, 0.55, -0.2]],
    [P.P10, [0.33, 0.9, -0.27]], [P.R, [0.4, 0.9, -0.17]],
  ];
  const reach: [number, number][] = [[P.P1, r1], [P.P2, 0.95], [P.P4, 0.97], [P.P6, 0.98], [P.P7, r7], [P.P8, 0.92], [P.P9, 0.74], [P.P95, 0.62], [P.P10, 0.58], [P.R, 0.5]];
  // shaft direction (world: the golfer faces +X, target −Z): parallel to the ground at P2/P6/P8, up at P3/P5/P9
  const shaftDir: Keys = [
    [P.P1, s1], [P.P2, norm([0.22, -0.06, 1])], [P.P3, norm([-0.35, 0.93, 0.12])], [P.P4, club.topShaft], [P.P5, norm([-0.35, 0.9, -0.2])],
    [P.P6, norm([0.22, -0.02, 1])], [P.P7, s7], [P.P8, norm([0.2, -0.05, -1])], [P.P9, norm([-0.45, 0.88, -0.15])], [P.P95, norm([0.25, 0.55, 0.8])],
    [P.P10, norm([0.45, -0.2, 0.87])], [P.R, norm([0.55, -0.5, 0.67])],
  ];
  const tgt: Vec3 = [0, 0, -1];
  const e2 = norm(sub(tgt, mul(s1, dot(tgt, s1))));
  const N = norm(cross(s1, e2));
  const s: Setup = {
    B, club, k, arm, shaft, pelvis0, ankles, keys: { turn, hip, bend, tilt, shift, arm: armKeys, reach, shaftDir, phi: [], off: [] }, e2,
    plane: { O: ball, e1: s1, e2, N },
  };
  // the club is driven through the swing plane: the shaft's in-plane angle and the head's distance off the plane
  // are interpolated (monotone, no overshoot) between the keyed shaft directions, so the head runs a smooth arc
  let prev = 0;
  for (const [t, v] of shaftDir) {
    const sk = v as Vec3;
    let phi = Math.atan2(dot(sk, e2), dot(sk, s1));
    while (phi - prev > Math.PI) phi -= 2 * Math.PI;
    while (phi - prev < -Math.PI) phi += 2 * Math.PI;
    prev = phi;
    s.keys.phi.push([t, phi]);
    s.keys.off.push([t, dot(sub(add(bodyAt(s, t).hands, mul(sk, shaft)), ball), N)]);
  }
  setupCache.set(key, s);
  return s;
}

/** Body and hands at time t (before the takeaway: the address). */
function bodyAt(s: Setup, t: number) {
  const K = s.keys;
  const turnDeg = herm1(K.turn, t);
  const fr = chestFrame(herm1(K.bend, t), herm1(K.tilt, t), turnDeg);
  const pelvis = add(s.pelvis0, mul(herm(K.shift, t) as Vec3, s.k));
  const C = add(pelvis, mul(fr.U, s.B.spine));
  const leadShoulder = add(C, mul(fr.Ld, s.B.shoulderHalf));
  const trailShoulder = sub(C, mul(fr.Ld, s.B.shoulderHalf));
  const hands = add(leadShoulder, mul(norm(fromChest(fr, herm(K.arm, t))), herm1(K.reach, t) * s.arm));
  return { fr, pelvis, C, leadShoulder, trailShoulder, hands, shoulderTurn: rad(turnDeg), hipTurn: rad(herm1(K.hip, t)) };
}

/** Club-only kinematics (used for the arc and the clearance checks): the club the figure swings. */
export function clubAt(heightM: number, clubId: ClubId, t: number): { hands: Vec3; head: Vec3; gripEnd: Vec3; shaftDir: Vec3 } {
  const s = setupOf(heightM, clubId);
  const { hands } = bodyAt(s, t);
  // head on the sphere |head − hands| = shaft at the keyed distance off the plane, at the keyed in-plane angle
  const { O, e1, e2, N } = s.plane;
  const delta = dot(sub(hands, O), N) - mono(s.keys.off, t);
  const rho = Math.sqrt(Math.max(0, s.shaft * s.shaft - delta * delta));
  const phi = mono(s.keys.phi, t);
  const head = add(sub(hands, mul(N, delta)), add(mul(e1, rho * Math.cos(phi)), mul(e2, rho * Math.sin(phi))));
  const shaftDir = norm(sub(head, hands));
  return { hands, head, gripEnd: sub(hands, mul(shaftDir, 0.1)), shaftDir };
}

export function swingPose(heightM: number, clubId: ClubId, t: number): SwingPose {
  const s = setupOf(heightM, clubId);
  const B = s.B;
  const club = clubAt(heightM, clubId, t);
  const { fr, pelvis, C, leadShoulder, trailShoulder, shoulderTurn, hipTurn } = bodyAt(s, t);
  const axis = fr.U;

  const up: Vec3 = [0, 1, 0];
  const hipOff: Vec3 = [0, 0, -B.hipHalf];
  const leadHip = add(pelvis, rotate(hipOff, up, hipTurn));
  const trailHip = add(pelvis, rotate(mul(hipOff, -1), up, hipTurn));

  const neck = add(C, mul(axis, B.neck * 0.6));
  // the head stays still with the eyes on the ball while the shoulders turn under it, and through impact
  // (also on an upward blow); it only releases toward the target once the ball has gone (DL-58)
  const lookUp = smooth(T_IMPACT + 0.05, T_FINISH, t);
  const headDir = norm(add(axis, [0.55 - 0.45 * lookUp, 0, -0.35 * lookUp]));
  const head = add(neck, mul(headDir, B.neck * 0.4 + B.headR));

  const leadHand = sub(club.hands, mul(club.shaftDir, 0.035));
  const trailHand = add(club.hands, mul(club.shaftDir, 0.045));
  const armL1 = B.upperArm;
  const armL2 = B.forearm + B.hand * 0.5;
  // elbows point down the body (lead) and down / behind (trail); the trail elbow leads toward the target as the
  // arms fold in the finish
  const poleLead: Vec3 = norm(add(mul(axis, -1), mul(fr.Ld, 0.3)));
  const fold = smooth(T_IMPACT + 0.04, T_REST, t);
  const poleTrail: Vec3 = norm(add(add(mul(axis, -1 + 0.6 * fold), mul(fr.Ld, -0.5 * (1 - fold) + 0.3 * fold)), mul(fr.F, 1.0 * fold)));
  const leadElbow = ik(leadShoulder, leadHand, armL1, armL2, poleLead);
  const trailElbow = ik(trailShoulder, trailHand, armL1, armL2, poleTrail);

  // legs: ankles planted; the trail heel releases and the trail foot rolls onto the toe in the finish
  // trail foot (DL-64): after impact it pivots on the toe — the heel rises until the foot stands almost on its
  // tip, and it turns with the hips so the laces face the target — and the trail knee follows toward the lead knee
  const release = smooth(T_IMPACT - 0.01, T_FINISH, t);
  const leadAnkle = s.ankles.lead;
  const footRun = B.footLen * 0.72;
  const footRise = B.ankleY - 0.012;
  const lf = Math.hypot(footRun, footRise);
  const a0 = Math.atan2(footRise, footRun);
  const head0 = 0.25;
  const heading = head0 + (-1.2 - head0) * release;
  const h0: Vec3 = [Math.cos(head0), 0, Math.sin(head0)];
  const hNow: Vec3 = [Math.cos(heading), 0, Math.sin(heading)];
  const toePivot: Vec3 = add(add(s.ankles.trail, mul(h0, footRun)), [0.015 * release * B.h, -s.ankles.trail[1] + 0.012, -0.04 * release * B.h]);
  const pitch = a0 + rad(72) * release;
  const trailAnkle: Vec3 = add(toePivot, add(mul(hNow, -lf * Math.cos(pitch)), [0, lf * Math.sin(pitch), 0]));
  const kneePole: Vec3 = [1, 0, 0];
  const leadKnee = ik(leadHip, leadAnkle, B.thigh, B.shank, rotate(kneePole, up, hipTurn * 0.3 - 0.15));
  const trailKnee = ik(trailHip, trailAnkle, B.thigh, B.shank, rotate(kneePole, up, hipTurn * 0.6 + 0.15));
  const toe = (a: Vec3, flare: number, lift = 0): Vec3 => add(a, [B.footLen * 0.72 * Math.cos(flare), -a[1] + 0.012 + lift, B.footLen * 0.72 * Math.sin(flare)]);

  return {
    pelvis, chest: add(C, mul(axis, -B.spine * 0.32)), neck, head,
    leadShoulder, trailShoulder, leadElbow, trailElbow, leadHand, trailHand,
    leadHip, trailHip, leadKnee, trailKnee, leadAnkle, trailAnkle,
    leadToe: toe(leadAnkle, -0.35), trailToe: toePivot,
    gripEnd: club.gripEnd, clubHead: club.head, shaftDir: club.shaftDir,
    faceDir: norm(cross(club.shaftDir, s.e2)),
    shoulderTurn, hipTurn, spineAxis: axis,
    // address shoulder line (lead − trail at zero turn) → actual shoulder line in the follow-through
    gazeLine: norm(add(mul([0, 0, -1], 1 - lookUp), mul(norm(sub(leadShoulder, trailShoulder)), lookUp))),
  };
}

// ---------------------------------------------------------------- world mapping + envelope

/**
 * World placement of the golfer: origin = ball on the hitting surface. A tilted 3D swing plate turns the
 * whole golfer about the ball: pitch about +X (+ = uphill, the target side −Z higher), then roll about +Z
 * (+ = ball above the feet, i.e. the ball side higher).
 */
export type GolferFrame = { origin: Vec3; handed: 'right' | 'left'; pitchDeg?: number; rollDeg?: number };

/** Rotation of the golfer frame as Euler XYZ angles (rad) — matrix Rx(pitch) · Rz(roll toward the ball side). */
export function frameEuler(f: GolferFrame): Vec3 {
  const m = f.handed === 'right' ? 1 : -1;
  return [rad(f.pitchDeg ?? 0), 0, rad(m * (f.rollDeg ?? 0))];
}

export function toWorld(p: Vec3, f: GolferFrame): Vec3 {
  const m = f.handed === 'right' ? 1 : -1;
  let x = m * p[0];
  let y = p[1];
  let z = p[2];
  if (f.pitchDeg || f.rollDeg) {
    const [ax, , az] = frameEuler(f);
    // Rz first (applied to the vector), then Rx
    const cz = Math.cos(az), sz = Math.sin(az);
    const x1 = x * cz - y * sz;
    const y1 = x * sz + y * cz;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    x = x1;
    y = y1 * cx - z * sx;
    z = y1 * sx + z * cx;
  }
  return [f.origin[0] + x, f.origin[1] + y, f.origin[2] + z];
}

/** Stance centre (between the ankles) on the hitting surface, world. */
export function stanceCentre(heightM: number, clubId: ClubId, f: GolferFrame): Vec3 {
  const s = setupOf(heightM, clubId);
  const a = s.ankles;
  return toWorld([(a.lead[0] + a.trail[0]) / 2, 0, (a.lead[2] + a.trail[2]) / 2], f);
}

export type SwingSample = { t: number; head: Vec3; hands: Vec3; gripEnd: Vec3; headR: number };

/** World-space samples of the club over the full motion (takeaway → finish). */
export function swingSamples(heightM: number, clubId: ClubId, f: GolferFrame, n = 160): SwingSample[] {
  const out: SwingSample[] = [];
  const headR = Math.max(CLUBS[clubId].head.w, CLUBS[clubId].head.d) / 2;
  // takeaway → follow-through peak, then the fall into the relaxed finish (DL-61)
  const ts = [...Array.from({ length: n + 1 }, (_, i) => T_TAKEAWAY + ((T_FINISH - T_TAKEAWAY) * i) / n),
    ...Array.from({ length: 24 }, (_, i) => T_FINISH + ((T_REST - T_FINISH) * (i + 1)) / 24)];
  for (const t of ts) {
    const c = clubAt(heightM, clubId, t);
    out.push({ t, head: toWorld(c.head, f), hands: toWorld(c.hands, f), gripEnd: toWorld(c.gripEnd, f), headR });
  }
  return out;
}

/** Highest point reached by any part of the club (head top), world Y. */
export function swingTopY(samples: SwingSample[]): { y: number; at: Vec3 } {
  let best = { y: -Infinity, at: [0, 0, 0] as Vec3 };
  for (const s of samples) {
    for (const p of [s.head, s.gripEnd]) {
      const y = p[1] + (p === s.head ? s.headR : 0.02);
      if (y > best.y) best = { y, at: p };
    }
  }
  return best;
}

export type Aabb = { min: Vec3; max: Vec3 };

function pointAabbDistance(p: Vec3, b: Aabb): number {
  const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
  const dy = Math.max(b.min[1] - p[1], 0, p[1] - b.max[1]);
  const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
  return Math.hypot(dx, dy, dz);
}

/** Minimum clearance between the club (shaft + head) and a box; ≤ 0 means contact. */
export function clubClearanceToBox(samples: SwingSample[], box: Aabb): { distance: number; at: Vec3 } {
  let best = { distance: Infinity, at: [0, 0, 0] as Vec3 };
  for (const s of samples) {
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      const p: Vec3 = [
        s.gripEnd[0] + (s.head[0] - s.gripEnd[0]) * u,
        s.gripEnd[1] + (s.head[1] - s.gripEnd[1]) * u,
        s.gripEnd[2] + (s.head[2] - s.gripEnd[2]) * u,
      ];
      const r = k === 6 ? s.headR : 0.012;
      const d = pointAabbDistance(p, box) - r;
      if (d < best.distance) best = { distance: d, at: p };
    }
  }
  return best;
}

/** Club extents in X/Z (for wall checks). */
export function swingExtents(samples: SwingSample[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of samples) {
    for (const p of [s.head, s.gripEnd]) {
      minX = Math.min(minX, p[0] - s.headR); maxX = Math.max(maxX, p[0] + s.headR);
      minZ = Math.min(minZ, p[2] - s.headR); maxZ = Math.max(maxZ, p[2] + s.headR);
    }
  }
  return { minX, maxX, minZ, maxZ };
}
