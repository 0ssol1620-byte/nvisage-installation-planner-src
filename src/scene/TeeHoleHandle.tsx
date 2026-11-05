/**
 * Tee hole on a custom mat / swing plate (DL-48): a ring at the ball that can be dragged across the plate.
 * The plate stays put; the tee, golfer, zones and sensor follow the hole. A move that would make a requirement
 * fail that is met now is refused, like dragging the mat.
 */
import type { ThreeEvent } from '@react-three/fiber';
import { useThree } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Layout } from '../domain/layout';
import { failingIds, newFailure } from '../domain/drag';
import { LIMITS } from '../domain/schema';
import { teeHoleLimits, withTeeHole } from '../domain/teeHole';
import { usePlanner } from '../store/plannerStore';
import { SCENE } from './colors';
import { useDragFeedback } from './teeDrag';

const cm = (v: number) => Math.round(v * 100) / 100;

export function TeeHoleHandle({ layout }: { layout: Layout }) {
  const setTeeHole = usePlanner((s) => s.setTeeHole);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const gl = useThree((s) => s.gl);
  const [hot, setHot] = useState(false);
  const drag = useRef<{ fails: Set<string> } | null>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const m = layout.equipment.mat;
  if (!m || m.model) return null;
  plane.constant = -layout.hittingSurfaceY;
  const [bx, by, bz] = layout.ball;

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    drag.current = { fails: failingIds(usePlanner.getState().state) };
    (e.target as unknown as Element).setPointerCapture?.(e.pointerId);
    if (controls) controls.enabled = false;
    gl.domElement.style.cursor = 'grabbing';
    useDragFeedback.setState({ dragging: true, blockedId: null });
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    if (!e.ray.intersectPlane(plane, hit)) return;
    const cur = usePlanner.getState().state;
    const side = cur.handedness === 'right' ? 1 : -1;
    const lim = teeHoleLimits(m.widthM, m.depthM, { side: LIMITS.matBallOffsetM[1], fwd: LIMITS.matTeeForwardM[1] });
    const clamp = (v: number, a: number) => Math.min(a, Math.max(-a, v));
    const ballOffsetM = cm(clamp(side * (hit.x - m.centerX), lim.side));
    const teeForwardM = cm(clamp(m.centerZ - hit.z, lim.fwd));
    if (ballOffsetM === cur.mat.ballOffsetM && teeForwardM === cur.mat.teeForwardM) return;
    const blocked = newFailure(cur, withTeeHole(cur, { ballOffsetM, teeForwardM }), drag.current.fails);
    if (blocked) {
      useDragFeedback.setState({ blockedId: blocked });
      return;
    }
    setTeeHole({ ballOffsetM, teeForwardM });
    useDragFeedback.setState({ blockedId: null });
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    drag.current = null;
    (e.target as unknown as Element).releasePointerCapture?.(e.pointerId);
    if (controls) controls.enabled = true;
    gl.domElement.style.cursor = hot ? 'move' : '';
    useDragFeedback.setState({ dragging: false });
    window.setTimeout(() => { if (!useDragFeedback.getState().dragging) useDragFeedback.setState({ blockedId: null }); }, 2200);
  };

  return (
    <group position={[bx, by + 0.008, bz]}>
      <mesh rotation-x={-Math.PI / 2} renderOrder={7}>
        <ringGeometry args={[0.05, hot ? 0.085 : 0.075, 48]} />
        <meshBasicMaterial color={hot ? SCENE.brand : '#FFFFFF'} transparent opacity={0.95} depthTest={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} renderOrder={7}>
        <circleGeometry args={[0.014, 20]} />
        <meshBasicMaterial color={hot ? SCENE.brand : '#FFFFFF'} depthTest={false} />
      </mesh>
      {/* larger, invisible grab area */}
      <mesh
        rotation-x={-Math.PI / 2}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerOver={(e) => { e.stopPropagation(); setHot(true); if (!drag.current) gl.domElement.style.cursor = 'move'; }}
        onPointerOut={() => { setHot(false); if (!drag.current) gl.domElement.style.cursor = ''; }}
      >
        <circleGeometry args={[0.15, 32]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
