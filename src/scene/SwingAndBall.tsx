import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Layout, Vec3 } from '../domain/layout';
import { GOLF_BALL_DIAMETER_M } from '../domain/layout';
import { T_IMPACT } from '../domain/swing';
import { useSwingClock } from '../store/swingClock';
import { SCENE } from './colors';

/** Estimated clubhead path, coloured backswing → follow-through, with the highest point marked. */
export function SwingArc({ layout }: { layout: Layout }) {
  const { points, colors } = useMemo(() => {
    // the drawn arc ends at the follow-through's highest point (DL-67): after it the golfer only lets the club
    // fold down behind the back, and drawing that drop hooked the end of the line back on itself. The checks still
    // use every sample.
    const all = layout.golfer.samples;
    let end = all.length - 1;
    for (let i = 0, best = -Infinity; i < all.length; i++) {
      if (all[i]!.t > T_IMPACT && all[i]!.head[1] > best) { best = all[i]!.head[1]; end = i; }
    }
    const s = all.slice(0, end + 1);
    const back = new THREE.Color('#8FD3FF');
    const thru = new THREE.Color(SCENE.brand);
    return {
      points: s.map((x) => x.head),
      colors: s.map((x) => (x.t < T_IMPACT ? back : thru).toArray() as [number, number, number]),
    };
  }, [layout.golfer.samples]);
  const top = layout.golfer.topAt;
  return (
    <group>
      <Line points={points} vertexColors={colors} lineWidth={2.4} transparent opacity={0.9} />
      <mesh position={[top[0], layout.golfer.topY, top[2]]}>
        <sphereGeometry args={[0.035, 16, 12]} />
        <meshBasicMaterial color={SCENE.warning} />
      </mesh>
    </group>
  );
}

/** Swing-clock time the ball takes from the tee to the screen. */
export const BALL_FLIGHT_T = 0.07;

/** Ball + flight to the screen after impact. Owns the ball mesh so it can leave the tee. */
export function BallFlight({ layout }: { layout: Layout }) {
  const ball = useRef<THREE.Mesh>(null);
  const flash = useRef<THREE.Mesh>(null);
  const start = layout.ball;
  const screen = layout.screen;
  const target: Vec3 | null = screen
    ? [start[0] * 0.6, screen.center[1] + screen.heightM * 0.12, screen.planeZ + 0.02]
    : null;
  const curve = useMemo(() => {
    if (!target) return null;
    const midP = new THREE.Vector3((start[0] + target[0]) / 2, Math.max(start[1], target[1]) + 0.45, (start[2] + target[2]) / 2);
    return new THREE.QuadraticBezierCurve3(new THREE.Vector3(...start), midP, new THREE.Vector3(...target));
  }, [start[0], start[1], start[2], target?.[0], target?.[1], target?.[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  const trailLine = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints(curve ? curve.getPoints(40) : []);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.85 }));
    l.visible = false;
    return l;
  }, [curve]);
  const trail = useRef<THREE.Line>(trailLine);
  trail.current = trailLine;

  useFrame(() => {
    const { t } = useSwingClock.getState();
    const b = ball.current;
    if (!b) return;
    const u = (t - T_IMPACT) / BALL_FLIGHT_T;
    if (!curve || u <= 0) {
      b.position.set(...start);
      b.visible = true;
      if (trail.current) trail.current.visible = false;
      if (flash.current) flash.current.visible = false;
      return;
    }
    if (u < 1) {
      b.position.copy(curve.getPoint(u));
      b.visible = true;
      if (trail.current) {
        trail.current.visible = true;
        trail.current.geometry.setDrawRange(0, Math.max(2, Math.floor(u * 41)));
        (trail.current.material as THREE.LineBasicMaterial).opacity = 0.85;
      }
      if (flash.current) flash.current.visible = false;
      return;
    }
    b.visible = false;
    // once the ball is in the screen the trail fades out quickly (gone well before the finish, DL-56)
    if (trail.current) {
      const fade = 1 - (u - 1) / 2;
      trail.current.visible = fade > 0;
      trail.current.geometry.setDrawRange(0, 41);
      (trail.current.material as THREE.LineBasicMaterial).opacity = 0.85 * Math.max(0, fade);
    }
    if (flash.current) {
      const k = Math.min(1, (u - 1) / 3);
      flash.current.visible = k < 1;
      flash.current.scale.setScalar(0.05 + k * 0.5);
      (flash.current.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }
  });

  return (
    <group>
      <mesh ref={ball} position={start} castShadow>
        <sphereGeometry args={[GOLF_BALL_DIAMETER_M / 2, 32, 16]} />
        <meshStandardMaterial color="#F7F7F2" roughness={0.35} />
      </mesh>
      {curve && <primitive object={trailLine} />}
      {target && (
        <mesh ref={flash} position={target} visible={false}>
          <ringGeometry args={[0.6, 1, 40]} />
          <meshBasicMaterial color="#FFFFFF" transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
