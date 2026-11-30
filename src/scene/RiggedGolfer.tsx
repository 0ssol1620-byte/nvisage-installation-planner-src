/**
 * Realistic golfer: Microsoft Rocketbox "Male_Adult_02" (MIT licence, src/assets/golfer/LICENSE-Rocketbox.md),
 * converted to GLB without its source metadata. The figure is driven by the same swing model as the
 * clearance checks (swing.ts): every frame the skeleton is aimed at the model's joint positions, the arms
 * and legs solved with two-bone IK on the figure's own bone lengths so the hands stay on the grip and the
 * feet on the hitting surface.
 *
 * All maths happens in the "pose space" of the swing model (metres, right-handed golfer facing +X, target −Z);
 * the parent group mirrors it for left-handers.
 */
import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ClubId, SwingPose } from '../domain/swing';
import { bodyOf, swingPose } from '../domain/swing';
import type { Vec3 } from '../domain/layout';
import { useSwingClock } from '../store/swingClock';
import golferUrl from '../assets/golfer/golfer.glb?url';
import bodyColorUrl from '../assets/golfer/m003_body_color.jpg';
import bodyNormalUrl from '../assets/golfer/m003_body_normal.jpg';
import headColorUrl from '../assets/golfer/m003_head_color.jpg';
import headNormalUrl from '../assets/golfer/m003_head_normal.jpg';
import opacityUrl from '../assets/golfer/m003_opacity.png';

/** Figure height in its own units (cm) — Rocketbox bind pose. */
const FIGURE_H = 182.2;
export const OCCLUDER_LAYER = 7;

const V = () => new THREE.Vector3();
const tv = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);

type Side = 'L' | 'R';
const B = (n: string) => `Bip01_${n}`;

/** Orthonormal basis (aim, up⊥, aim×up) as a rotation. */
function frame(aim: THREE.Vector3, up: THREE.Vector3): THREE.Quaternion {
  const x = aim.clone().normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x));
  if (y.lengthSq() < 1e-10) y.set(0, 1, 0).addScaledVector(x, -x.y);
  y.normalize();
  const z = V().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Two-bone IK: middle joint for root→target with lengths l1, l2, bending toward `pole`. */
function ik(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const d = V().subVectors(target, root);
  const dist = Math.min(d.length(), l1 + l2 - 1e-5);
  const dir = d.normalize();
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (p.lengthSq() < 1e-10) p.set(0, 0, 1);
  p.normalize();
  return root.clone().addScaledVector(dir, a).addScaledVector(p, h);
}

const TEXTURE_URLS = [bodyColorUrl, bodyNormalUrl, headColorUrl, headNormalUrl, opacityUrl];

/**
 * Textures suspend like the GLB, so the figure only replaces the mannequin once it can be drawn complete
 * (frameloop "demand": a texture that arrived later would leave the figure black until the next redraw).
 */
function useFigureMaterials() {
  const [bodyC, bodyN, headC, headN, opacity] = useTexture(TEXTURE_URLS);
  return useMemo(() => {
    for (const t of [bodyC, headC, opacity]) t!.colorSpace = THREE.SRGBColorSpace;
    for (const t of [bodyC, bodyN, headC, headN, opacity]) { t!.anisotropy = 4; t!.needsUpdate = true; }
    return {
      m003_body: new THREE.MeshStandardMaterial({ map: bodyC, normalMap: bodyN, roughness: 0.82, metalness: 0 }),
      m003_head: new THREE.MeshStandardMaterial({ map: headC, normalMap: headN, roughness: 0.62, metalness: 0 }),
      // hair cards: a little self-light so back faces and shadowed strands stay blonde instead of going black (DL-59)
      m003_opacity: new THREE.MeshStandardMaterial({ map: opacity, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.75, metalness: 0, color: new THREE.Color(0.25, 0.25, 0.25), emissive: new THREE.Color('#ffffff'), emissiveMap: opacity, emissiveIntensity: 1.0 }),
    } as Record<string, THREE.MeshStandardMaterial>;
  }, [bodyC, bodyN, headC, headN, opacity]);
}

type Rest = {
  /** pose-space bind data per bone */
  pos: Map<string, THREE.Vector3>;
  quat: Map<string, THREE.Quaternion>;
  /** local transforms the pose starts from every frame (bind + grip + leg/arm scale) */
  local: Map<THREE.Bone, { q: THREE.Quaternion; p: THREE.Vector3; s: THREE.Vector3 }>;
  len: Record<string, number>;
  ankleH: number;
  /** foot pitch (toe below ankle, rad) of the pose the rest was set up from: the flat-foot reference */
  footPitch0: { L: number; R: number };
};

export function RiggedGolfer({ heightM, club, onReady }: { heightM: number; club: ClubId; onReady?: () => void }) {
  const gltf = useGLTF(golferUrl);
  const mats = useFigureMaterials();
  const invalidate = useThree((st) => st.invalidate);
  const space = useRef<THREE.Group>(null);
  const lastKey = useRef('');

  const { root, bones } = useMemo(() => {
    const r = cloneSkinned(gltf.scene) as THREE.Object3D;
    const map = new Map<string, THREE.Bone>();
    r.traverse((o) => {
      if ((o as THREE.Bone).isBone) map.set(o.name, o as THREE.Bone);
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        const next = list.map((x) => mats[x.name] ?? mats.m003_body!);
        m.material = Array.isArray(m.material) ? next : next[0]!;
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        m.layers.enable(OCCLUDER_LAYER);
      }
    });
    return { root: r, bones: map };
  }, [gltf.scene, mats]);

  // torso surface samples (≈900 vertices of the chest, belly and hips) used to keep the arms outside the body
  const torsoIdx = useMemo(() => {
    const list: { m: THREE.SkinnedMesh; i: number }[] = [];
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      const si = m.geometry.attributes.skinIndex!, sw = m.geometry.attributes.skinWeight!;
      for (let i = 0; i < si.count; i++) {
        let best = 0, bw = 0;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
        if (/Spine|Pelvis|Neck$/.test(m.skeleton.bones[best]!.name)) list.push({ m, i });
      }
    });
    const stride = Math.max(1, Math.floor(list.length / 900));
    return list.filter((_, k) => k % stride === 0);
  }, [root]);

  const s = heightM / FIGURE_H; // cm → metres at the golfer's height
  const rest = useRef<Rest | null>(null);
  const restKey = useRef('');

  // pose-space helpers (space = this component's group; the mirror lives above it)
  const inv = useMemo(() => new THREE.Matrix4(), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const spacePos = (b: THREE.Object3D) => {
    m4.multiplyMatrices(inv, b.matrixWorld);
    return V().setFromMatrixPosition(m4);
  };
  const spaceQuat = (b: THREE.Object3D) => {
    m4.multiplyMatrices(inv, b.matrixWorld);
    const p = V(), q = new THREE.Quaternion(), sc = V();
    m4.decompose(p, q, sc);
    return q;
  };
  const refresh = () => {
    space.current!.updateMatrixWorld(true);
    inv.copy(space.current!.matrixWorld).invert();
  };
  /** Rotate bone b so the frame (a0, u0) it had at rest becomes (a1, u1). */
  const aimBone = (name: string, a0: THREE.Vector3, u0: THREE.Vector3, a1: THREE.Vector3, u1: THREE.Vector3) => {
    const b = bones.get(B(name));
    const r = rest.current!;
    if (!b || !b.parent) return;
    const R = frame(a1, u1).multiply(frame(a0, u0).invert());
    const target = R.multiply(r.quat.get(name)!.clone());
    const parentQ = spaceQuat(b.parent);
    b.quaternion.copy(parentQ.invert().multiply(target));
    b.updateMatrixWorld(true);
  };

  const setupRest = (pose: SwingPose) => {
    // reset to bind, apply grip + proportions, then record pose-space rest frames
    const local: Rest['local'] = new Map();
    bones.forEach((b) => local.set(b, { q: b.userData.bindQ ?? b.quaternion.clone(), p: b.userData.bindP ?? b.position.clone(), s: b.userData.bindS ?? b.scale.clone() }));
    bones.forEach((b) => {
      b.userData.bindQ ??= b.quaternion.clone();
      b.userData.bindP ??= b.position.clone();
      b.userData.bindS ??= b.scale.clone();
      b.quaternion.copy(b.userData.bindQ);
      b.position.copy(b.userData.bindP);
      b.scale.copy(b.userData.bindS);
    });
    refresh();
    const P = (n: string) => spacePos(bones.get(B(n))!);
    const BB = bodyOf(heightM);

    // legs: the figure's legs are shorter than the anthropometric model's; scale them (uniformly, from the hip)
    // so the feet reach the surface with the knees flexed as in the swing model
    const legLen = P('L_Thigh').distanceTo(P('L_Calf')) + P('L_Calf').distanceTo(P('L_Foot'));
    const ankleH0 = P('L_Foot').y - Math.min(P('L_Toe0').y, P('L_Foot').y - 0.05 * heightM);
    const hipY = (pose.leadHip[1] + pose.trailHip[1]) / 2;
    let k = 1;
    for (let i = 0; i < 3; i++) {
      const need = Math.hypot(hipY - (BB.ankleY * 0 + ankleH0 * k), pose.leadHip[0] - pose.leadAnkle[0], pose.leadHip[2] - pose.leadAnkle[2]) / 0.985;
      k = Math.min(1.14, Math.max(1, need / legLen));
    }
    for (const sd of ['L', 'R'] as Side[]) bones.get(B(`${sd}_Thigh`))!.scale.multiplyScalar(k);
    // arms: reach from the shoulder to the grip at address
    const armLen = P('L_UpperArm').distanceTo(P('L_Forearm')) + P('L_Forearm').distanceTo(P('L_Hand'));
    const reach = tv(pose.leadShoulder).distanceTo(tv(pose.leadHand));
    const ka = Math.min(1.1, Math.max(1, (reach * 0.97) / armLen));
    for (const sd of ['L', 'R'] as Side[]) bones.get(B(`${sd}_UpperArm`))!.scale.multiplyScalar(ka);
    refresh();

    // grip: curl the fingers toward the palm (fixed per joint)
    for (const sd of ['L', 'R'] as Side[]) {
      const hand = P(`${sd}_Hand`);
      const f = P(`${sd}_Finger2`).sub(hand).normalize();
      const toBody = V().set(-hand.x, 0, -hand.z * 0).addScaledVector(f, 0);
      const n = toBody.addScaledVector(f, -toBody.dot(f)).normalize();
      const axis = V().crossVectors(f, n).normalize();
      const curl = (name: string, deg: number) => {
        const b = bones.get(B(name));
        if (!b || !b.parent) return;
        const kp = axis.clone().applyQuaternion(spaceQuat(b.parent).invert());
        b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(kp, (deg * Math.PI) / 180));
        b.updateMatrixWorld(true);
      };
      for (const fi of [1, 2, 3, 4]) {
        curl(`${sd}_Finger${fi}`, 58);
        curl(`${sd}_Finger${fi}1`, 78);
        curl(`${sd}_Finger${fi}2`, 52);
      }
      curl(`${sd}_Finger0`, 18);
      curl(`${sd}_Finger01`, 25);
    }
    refresh();

    const pos = new Map<string, THREE.Vector3>();
    const quat = new Map<string, THREE.Quaternion>();
    bones.forEach((b, name) => {
      const short = name.replace(/^Bip01_/, '');
      pos.set(short, spacePos(b));
      quat.set(short, spaceQuat(b));
    });
    bones.forEach((b) => local.set(b, { q: b.quaternion.clone(), p: b.position.clone(), s: b.scale.clone() }));
    const d = (a: string, b2: string) => pos.get(a)!.distanceTo(pos.get(b2)!);
    rest.current = {
      pos, quat, local,
      len: {
        L_up: d('L_UpperArm', 'L_Forearm'), L_lo: d('L_Forearm', 'L_Hand'), R_up: d('R_UpperArm', 'R_Forearm'), R_lo: d('R_Forearm', 'R_Hand'),
        L_th: d('L_Thigh', 'L_Calf'), L_sh: d('L_Calf', 'L_Foot'), R_th: d('R_Thigh', 'R_Calf'), R_sh: d('R_Calf', 'R_Foot'),
        L_hand: d('L_Hand', 'L_Finger2'), R_hand: d('R_Hand', 'R_Finger2'),
      },
      ankleH: pos.get('L_Foot')!.y - Math.min(pos.get('L_Toe0')!.y, pos.get('L_Foot')!.y) + Math.max(0, pos.get('L_Toe0')!.y),
      footPitch0: {
        L: Math.atan2(-(pose.leadToe[1] - pose.leadAnkle[1]), Math.hypot(pose.leadToe[0] - pose.leadAnkle[0], pose.leadToe[2] - pose.leadAnkle[2])),
        R: Math.atan2(-(pose.trailToe[1] - pose.trailAnkle[1]), Math.hypot(pose.trailToe[0] - pose.trailAnkle[0], pose.trailToe[2] - pose.trailAnkle[2])),
      },
    };
  };

  const apply = (p: SwingPose) => {
    const r = rest.current!;
    r.local.forEach((v, b) => {
      b.quaternion.copy(v.q);
      b.position.copy(v.p);
      b.scale.copy(v.s);
    });
    refresh();
    const R = (n: string) => r.pos.get(n)!;
    const sub = (a: THREE.Vector3, b: THREE.Vector3) => V().subVectors(a, b);
    const restShoulders = sub(R('L_UpperArm'), R('R_UpperArm'));
    const restHips = sub(R('L_Thigh'), R('R_Thigh'));
    const lead = { sh: tv(p.leadShoulder), el: tv(p.leadElbow), hand: tv(p.leadHand), hip: tv(p.leadHip), knee: tv(p.leadKnee), ankle: tv(p.leadAnkle), toe: tv(p.leadToe) };
    const trail = { sh: tv(p.trailShoulder), el: tv(p.trailElbow), hand: tv(p.trailHand), hip: tv(p.trailHip), knee: tv(p.trailKnee), ankle: tv(p.trailAnkle), toe: tv(p.trailToe) };
    const shoulders = sub(lead.sh, trail.sh);
    const hips = sub(lead.hip, trail.hip);
    const pelvis = tv(p.pelvis);
    const shoulderMid = lead.sh.clone().add(trail.sh).multiplyScalar(0.5);

    // root: pelvis bone at the swing model's hip centre
    const pb = bones.get(B('Pelvis'))!;
    const parentInv = V().copy(pelvis);
    m4.multiplyMatrices(inv, pb.parent!.matrixWorld).invert();
    pb.position.copy(parentInv.applyMatrix4(m4));
    pb.updateMatrixWorld(true);
    const spineUp = sub(shoulderMid, pelvis);
    aimBone('Pelvis', sub(R('Spine'), R('Pelvis')), restHips, tv(p.spineAxis), hips);
    // spine: the shoulder line takes over from the hip line as the chain goes up
    const blend = (k: number) => hips.clone().normalize().lerp(shoulders.clone().normalize(), k);
    // (the thighs hang off Bip01_Spine in this rig: it stays with the hips so the hip joints turn with the pelvis)
    aimBone('Spine', sub(R('Spine1'), R('Spine')), restShoulders, spineUp, blend(0.12));
    aimBone('Spine1', sub(R('Spine2'), R('Spine1')), restShoulders, spineUp, blend(0.55));
    aimBone('Spine2', sub(R('Neck'), R('Spine2')), restShoulders, spineUp, blend(1));
    // the clavicles hang off Bip01_Neck: keep them with the chest, not with the head that holds on the ball (DL-60)
    const clav = (['L', 'R'] as Side[]).map((sd) => [bones.get(B(`${sd}_Clavicle`))!, spaceQuat(bones.get(B(`${sd}_Clavicle`))!)] as const);
    const headDir = sub(tv(p.head), tv(p.neck));
    // the face keeps to the gaze line (eyes on the ball until after impact); the neck takes half the twist
    const gaze = tv(p.gazeLine);
    aimBone('Neck', sub(R('Head'), R('Neck')), restShoulders, headDir, shoulders.clone().normalize().lerp(gaze, 0.5));
    aimBone('Head', V().set(0, 1, 0), restShoulders, headDir, gaze);
    for (const [cb, q] of clav) {
      cb.quaternion.copy(spaceQuat(cb.parent!).invert().multiply(q));
      cb.updateMatrixWorld(true);
    }
    const chestFwd = V().crossVectors(shoulders, spineUp).normalize();
    const side = shoulders.clone().normalize();
    const upN = spineUp.clone().normalize();

    const shaft = tv(p.shaftDir).normalize();
    // the figure's own torso surface this frame (sampled vertices + normals): an arm that would pass through it
    // swings its elbow out, and failing that the shoulder comes forward (DL-64)
    const ks = heightM / 1.75;
    const tp: THREE.Vector3[] = [];
    const tn: THREE.Vector3[] = [];
    {
      const acc = new THREE.Matrix4();
      const bmx = new THREE.Matrix4();
      for (const { m, i } of torsoIdx) {
        const v = V();
        m.getVertexPosition(i, v);
        tp.push(v.applyMatrix4(m.matrixWorld).applyMatrix4(inv));
        const si = m.geometry.attributes.skinIndex!, sw = m.geometry.attributes.skinWeight!;
        acc.elements.fill(0);
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (!w) continue;
          const bi = si.getComponent(i, k);
          bmx.multiplyMatrices(m.skeleton.bones[bi]!.matrixWorld, m.skeleton.boneInverses[bi]!);
          for (let e = 0; e < 16; e++) acc.elements[e]! += w * bmx.elements[e]!;
        }
        const n = V().fromBufferAttribute(m.geometry.attributes.normal as THREE.BufferAttribute, i)
          .transformDirection(m.bindMatrix).transformDirection(acc).transformDirection(m.bindMatrixInverse)
          .transformDirection(m.matrixWorld).transformDirection(inv);
        tn.push(n);
      }
    }
    /** How far (m) an arm (shoulder S, elbow E, wrist W) reaches into the torso surface; 0 when clear. */
    const pen = (S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3) => {
      let worst = 0;
      const test = (q: THREE.Vector3, rad: number) => {
        if (q.distanceTo(S) < 0.1 * ks) return;
        let bd = Infinity, bi = -1;
        for (let i = 0; i < tp.length; i++) {
          const d = q.distanceToSquared(tp[i]!);
          if (d < bd) { bd = d; bi = i; }
        }
        if (bi < 0 || bd > 0.2 * 0.2) return;
        const sdf = sub(q, tp[bi]!).dot(tn[bi]!);
        worst = Math.max(worst, rad * ks - sdf);
      };
      for (let a = 0; a <= 1.0001; a += 0.1) test(S.clone().lerp(E, a), 0.048);
      for (let a = 0; a <= 1.0001; a += 0.125) test(E.clone().lerp(W, a), 0.04 - 0.008 * a);
      return worst;
    };

    for (const [sd, j] of [['L', lead], ['R', trail]] as [Side, typeof lead][]) {
      const up = `${sd}_UpperArm`, lo = `${sd}_Forearm`, hd = `${sd}_Hand`;
      // the grip sits in the palm: the wrist is a hand-length back from the shaft, toward the elbow
      const toElbow = sub(j.el, j.hand);
      toElbow.addScaledVector(shaft, -toElbow.dot(shaft)).normalize();
      const W = j.hand.clone().addScaledVector(toElbow, r.len[`${sd}_hand`]! * 0.62).addScaledVector(shaft, -0.012);
      // shoulder girdle: when the arm reaches across the chest the shoulder comes forward round the ribs
      // (protraction), and when the hand is out of reach the shoulder blade slides toward it, so the arm passes
      // in front of the chest and the hands stay on the grip instead of the arm cutting into the torso (DL-60)
      const cb = bones.get(B(`${sd}_Clavicle`))!;
      const Cl = spacePos(cb);
      const S0 = spacePos(bones.get(B(up))!);
      const out = sd === 'L' ? 1 : -1;
      const across = THREE.MathUtils.clamp((-out * sub(W, shoulderMid).dot(side)) / (0.3 * heightM / 1.75), 0, 1);
      const reachLen = (r.len[`${sd}_up`]! + r.len[`${sd}_lo`]!) * 0.995;
      const short = Math.max(0, S0.distanceTo(W) - reachLen);
      const S1 = S0.clone()
        .addScaledVector(chestFwd, 0.06 * (heightM / 1.75) * across)
        .addScaledVector(side, -out * 0.015 * across);
      const toW = sub(W, S1);
      S1.addScaledVector(toW.normalize(), Math.min(short, 0.1 * (heightM / 1.75)));
      // keep the girdle on the ribcage: no pulling down into the chest
      if (S1.clone().sub(S0).dot(upN) < -0.02) S1.addScaledVector(upN, -0.02 - S1.clone().sub(S0).dot(upN));
      const dq = new THREE.Quaternion().setFromUnitVectors(sub(S0, Cl).normalize(), sub(S1, Cl).normalize());
      cb.quaternion.copy(spaceQuat(cb.parent!).invert().multiply(dq.multiply(spaceQuat(cb))));
      cb.updateMatrixWorld(true);
      let S = spacePos(bones.get(B(up))!);
      let E = ik(S, W, r.len[`${sd}_up`]!, r.len[`${sd}_lo`]!, sub(j.el, S));
      if (pen(S, E, W) > 0.004) {
        // swing the elbow round the shoulder–wrist line (smallest turn that clears), then bring the shoulder forward
        const axis = sub(W, S).normalize();
        const off = sub(E, S);
        let best = { e: E, p: pen(S, E, W), a: 0 };
        for (let deg = 5; deg <= 120 && best.p > 0.004; deg += 5) {
          for (const sgn of [1, -1]) {
            const e = S.clone().add(off.clone().applyAxisAngle(axis, (sgn * deg * Math.PI) / 180));
            const pp = pen(S, e, W);
            if (pp < best.p - 1e-4) best = { e, p: pp, a: deg };
            if (pp <= 0.004) break;
          }
        }
        E = best.e;
        if (best.p > 0.004) {
          for (let k = 1; k <= 8 && pen(S, E, W) > 0.004; k++) {
            const S2 = S.clone().addScaledVector(chestFwd, 0.01 * ks);
            const dq = new THREE.Quaternion().setFromUnitVectors(sub(S, Cl).normalize(), sub(S2, Cl).normalize());
            cb.quaternion.copy(spaceQuat(cb.parent!).invert().multiply(dq.multiply(spaceQuat(cb))));
            cb.updateMatrixWorld(true);
            S = spacePos(bones.get(B(up))!);
            E = ik(S, W, r.len[`${sd}_up`]!, r.len[`${sd}_lo`]!, sub(E, S));
          }
        }
      }
      const pitRest = R(up).clone().add(R(hd)).multiplyScalar(0.5).sub(R(lo));
      const pit = S.clone().add(W).multiplyScalar(0.5).sub(E);
      if (pit.lengthSq() < 1e-8) pit.copy(sub(S, j.el));
      aimBone(up, sub(R(lo), R(up)), pitRest, sub(E, S), pit);
      aimBone(lo, sub(R(hd), R(lo)), pitRest, sub(W, E), pit);
      // hand: knuckles over the shaft, thumb down the shaft
      aimBone(hd, sub(R(`${sd}_Finger2`), R(hd)), sub(R(`${sd}_Finger0`), R(hd)), sub(j.hand, W), shaft);
    }

    for (const [sd, j] of [['L', lead], ['R', trail]] as [Side, typeof lead][]) {
      const th = `${sd}_Thigh`, ca = `${sd}_Calf`, ft = `${sd}_Foot`;
      const H = spacePos(bones.get(B(th))!);
      const A = j.ankle.clone();
      A.y = j.ankle.y - bodyOf(heightM).ankleY + r.ankleH;
      const K = ik(H, A, r.len[`${sd}_th`]!, r.len[`${sd}_sh`]!, sub(j.knee, H));
      const pitRest = R(th).clone().add(R(ft)).multiplyScalar(0.5).sub(R(ca));
      const pit = H.clone().add(A).multiplyScalar(0.5).sub(K);
      if (pit.lengthSq() < 1e-8) pit.copy(sub(H, j.knee));
      aimBone(th, sub(R(ca), R(th)), pitRest, sub(K, H), pit);
      aimBone(ca, sub(R(ft), R(ca)), pitRest, sub(A, K), pit);
      // foot: heading from the pose, pitch = the pose's pitch above its flat (address) pitch added to the rest pitch,
      // so a heel lift (trail foot onto the toe) shows; a flat foot keeps the bind-pose pitch
      const toeRest = sub(R(`${sd}_Toe0`), R(ft));
      const d = sub(j.toe, j.ankle);
      const flat = Math.hypot(d.x, d.z) || 1e-6;
      const lift = Math.atan2(-d.y, flat) - (sd === 'L' ? r.footPitch0.L : r.footPitch0.R);
      const restRun = Math.hypot(toeRest.x, toeRest.z);
      const restPitch = Math.atan2(-toeRest.y, restRun);
      const lr = toeRest.length();
      // the pose lifts from its flat pitch to vertical; the figure's foot goes from its rest pitch to 85° (on the toe)
      const p0 = sd === 'L' ? r.footPitch0.L : r.footPitch0.R;
      const frac = Math.max(0, Math.min(1, lift / (Math.PI / 2 - p0)));
      const pitch = restPitch + frac * ((85 * Math.PI) / 180 - restPitch);
      const toe = V().set(d.x / flat, 0, d.z / flat).multiplyScalar(lr * Math.cos(pitch)).setY(-lr * Math.sin(pitch));
      // laces: pitching the toe down by (pitch − restPitch) tips the instep toward the heading (DL-67: the sign was
      // reversed, which rolled the trail foot over so the ankle looked broken backwards in the finish)
      const dp = pitch - restPitch;
      aimBone(ft, toeRest, V().set(0, 1, 0), toe, V().set(0, Math.cos(dp), 0).addScaledVector(V().set(d.x / flat, 0, d.z / flat), Math.sin(dp)));
    }
  };

  useLayoutEffect(() => {
    lastKey.current = '';
    rest.current = null;
    onReady?.();
    invalidate();
  }, [root, onReady, invalidate]);

  useFrame(() => {
    if (!space.current) return;
    const t = useSwingClock.getState().t;
    const key = `${t.toFixed(4)}|${heightM}|${club}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    const rk = `${heightM}|${club}`;
    if (!rest.current || restKey.current !== rk) {
      setupRest(swingPose(heightM, club, 0));
      restKey.current = rk;
    }
    apply(swingPose(heightM, club, t));
  });

  return (
    <group ref={space}>
      <group scale={s}>
        <primitive object={root} />
      </group>
    </group>
  );
}


useGLTF.preload(golferUrl);
useTexture.preload(TEXTURE_URLS);
