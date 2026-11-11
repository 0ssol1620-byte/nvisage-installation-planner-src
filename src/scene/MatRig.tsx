import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Layout } from '../domain/layout';
import { frameEuler } from '../domain/swing';
import { useDragFeedback, useTeeDrag } from './teeDrag';
import logoUrl from '../assets/nvisage-logo-white-green.png';

/** Procedural turf (no external texture): fine noise + mowing stripes. */
export function makeTurf(base: string, light: string, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() > 0.5 ? light : 'rgba(0,0,0,0.25)';
    g.globalAlpha = 0.18 + rnd() * 0.25;
    g.fillRect(rnd() * 256, rnd() * 256, 1, 2 + rnd() * 3);
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const LOGO_ASPECT = 0.42 / 0.124;

/**
 * Hitting mat / swing platform. Draggable in 3D and Top views: moves the tee (and everything
 * that follows it — sensor, zones, golfer) on the hitting-surface plane, clamped to the room; moves that
 * would break a requirement are refused (teeDrag.ts). A 3D swing plate tilts about the ball.
 */
export function MatRig({ layout, show }: { layout: Layout; show: boolean }) {
  const turf = useMemo(() => makeTurf('#2E6B37', '#5FA765', 7), []);
  const strip = useMemo(() => makeTurf('#3C8A47', '#86C48A', 11), []);
  const logo = useMemo(() => {
    const t = new THREE.TextureLoader().load(logoUrl);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  const handlers = useTeeDrag(layout);
  const blocked = useDragFeedback((s) => s.blockedId !== null && s.dragging);

  const mat = layout.mat;
  const surfaceY = layout.hittingSurfaceY;
  const [tx, , tz] = layout.ball;

  if (!mat || !show) {
    // still allow dragging the tee by grabbing a disc around the ball
    return (
      <mesh position={[tx, surfaceY + 0.002, tz]} rotation-x={-Math.PI / 2} {...handlers}>
        <circleGeometry args={[0.25, 32]} />
        <meshBasicMaterial color="#FFFFFF" transparent opacity={0.08} depthWrite={false} />
      </mesh>
    );
  }
  const [w, hgt, d] = mat.size;
  // hitting insert (HotShot: 12″ × 30″ strip centred on the tee) or a full-depth strip on custom mats
  const ins = layout.matInsert;
  const sw = ins ? ins.maxX - ins.minX : 0.3;
  const sd = ins ? ins.maxZ - ins.minZ : d - 0.03;
  const ox = tx - mat.center[0];
  const oz = tz - mat.center[2];
  turf.repeat.set(w / 0.5, d / 0.5);
  strip.repeat.set(sw / 0.5, sd / 0.5);
  const platform = hgt >= 0.05;
  const stanceSide = layout.golfer.frame.handed === 'right' ? -1 : 1;
  const logoLen = Math.min(0.42, d - 0.12);
  const body = layout.plateTop;
  return (
    <group {...handlers}>
      {/* base / swing platform: a box, or for a tilted 3D swing plate a body standing on the floor under the tilted top */}
      {body ? (
        <PlateBody corners={body.corners} color={blocked ? '#5A2320' : '#3B3631'} />
      ) : (
        <mesh position={mat.center} castShadow receiveShadow>
          <boxGeometry args={[w, hgt, d]} />
          <meshStandardMaterial color={blocked ? '#5A2320' : platform ? '#3B3631' : '#151818'} roughness={0.85} />
        </mesh>
      )}
    {/* hitting surface: tilts about the ball (3D swing plate) */}
    <group position={[tx, surfaceY, tz]} rotation={frameEuler(layout.golfer.frame)}>
    <group position={[mat.center[0] - tx, -hgt / 2, mat.center[2] - tz]}>
      <mesh position={[0, hgt / 2 + 0.0006, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[w - 0.03, d - 0.03]} />
        <meshStandardMaterial map={turf} roughness={1} />
      </mesh>
      {/* hitting strip along the target line, centred on the tee */}
      <mesh position={[ox, hgt / 2 + 0.0012, ins ? oz : 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[sw, sd]} />
        <meshStandardMaterial map={strip} roughness={1} />
      </mesh>
      {/* NVISAGE logo on the stance side, running along the mat and kept inside its turf (0.06 m margin) */}
      {w > 0.9 && d > 0.6 && (
        <mesh position={[stanceSide * (w / 2 - 0.2), hgt / 2 + 0.0016, d / 2 - 0.06 - logoLen / 2]} rotation-x={-Math.PI / 2} rotation-z={stanceSide > 0 ? Math.PI / 2 : -Math.PI / 2}>
          <planeGeometry args={[logoLen, logoLen / LOGO_ASPECT]} />
          <meshBasicMaterial map={logo} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {/* rubber tee */}
      <mesh position={[ox, hgt / 2 + 0.002, oz]}>
        <cylinderGeometry args={[0.009, 0.011, 0.004, 12]} />
        <meshStandardMaterial color="#202426" roughness={0.6} />
      </mesh>
    </group>
    </group>
    </group>
  );
}

/** Prism from the floor up to the four tilted top corners (vertical sides, flat-shaded). */
function PlateBody({ corners, color }: { corners: [number, number, number][]; color: string }) {
  const geo = useMemo(() => {
    const top = corners.map(([x, y, z]) => new THREE.Vector3(x, Math.max(y, 0.002), z));
    const bot = corners.map(([x, , z]) => new THREE.Vector3(x, 0, z));
    const v = [...bot, ...top];
    // faces wound counter-clockwise seen from outside: bottom, top, then the four sides
    const idx = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];
    const g = new THREE.BufferGeometry().setFromPoints(v);
    g.setIndex(idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    g.dispose();
    return flat;
  }, [corners]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={0.85} side={THREE.DoubleSide} />
    </mesh>
  );
}
