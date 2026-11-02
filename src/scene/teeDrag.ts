/**
 * Dragging the tee (mat, swing plate or golfer) in the 3D / Top views. A move that would make a
 * requirement fail that is met now is refused — the tee stops at the last position that still works and
 * the viewport says why (owner feedback 2026-11-02). Sliding along a limit is kept: when the full move is
 * refused, the X-only and Z-only moves are tried.
 */
import type { ThreeEvent } from '@react-three/fiber';
import { useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { create } from 'zustand';
import type { Layout } from '../domain/layout';
import { failingIds as failing, newFailure } from '../domain/drag';
import type { PlannerStateV1 } from '../domain/schema';
import { usePlanner } from '../store/plannerStore';

/** UI-only feedback while dragging: the check that blocked the last move. */
export const useDragFeedback = create<{ blockedId: string | null; dragging: boolean }>(() => ({ blockedId: null, dragging: false }));

const SNAP = 0.01;

export function useTeeDrag(layout: Layout) {
  const setTee = usePlanner((s) => s.setTee);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const gl = useThree((s) => s.gl);
  const drag = useRef<{ dx: number; dz: number; fails: Set<string> } | null>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  plane.constant = -layout.hittingSurfaceY;
  const [tx, , tz] = layout.ball;
  const b = layout.room.bounds;

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!e.ray.intersectPlane(plane, hit)) return;
    drag.current = { dx: tx - hit.x, dz: tz - hit.z, fails: failing(usePlanner.getState().state) };
    (e.target as unknown as Element).setPointerCapture?.(e.pointerId);
    if (controls) controls.enabled = false;
    gl.domElement.style.cursor = 'grabbing';
    useDragFeedback.setState({ dragging: true, blockedId: null });
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    if (!e.ray.intersectPlane(plane, hit)) return;
    const snap = (v: number) => Math.round(v / SNAP) * SNAP;
    const xM = Math.round(Math.min(b.maxX - 0.1, Math.max(b.minX + 0.1, snap(hit.x + d.dx))) * 1000) / 1000;
    const zM = Math.round(Math.min(b.maxZ - 0.1, Math.max(b.minZ + 0.1, snap(hit.z + d.dz))) * 1000) / 1000;
    const cur = usePlanner.getState().state;
    if (xM === cur.tee.xM && zM === cur.tee.zM) return;
    const at = (x: number, z: number): PlannerStateV1 => ({ ...cur, tee: { xM: x, zM: z } });
    const blocked = newFailure(cur, at(xM, zM), d.fails);
    if (!blocked) {
      setTee({ xM, zM });
      useDragFeedback.setState({ blockedId: null });
      return;
    }
    // go as far as the requirements allow along the move (bisection, ~1 cm), and name what fails just beyond
    let lo = 0;
    let hi = 1;
    const lerp = (u: number): [number, number] => [
      Math.round((cur.tee.xM + (xM - cur.tee.xM) * u) * 1000) / 1000,
      Math.round((cur.tee.zM + (zM - cur.tee.zM) * u) * 1000) / 1000,
    ];
    for (let i = 0; i < 9; i++) {
      const m = (lo + hi) / 2;
      if (newFailure(cur, at(...lerp(m)), d.fails)) hi = m;
      else lo = m;
    }
    const reason = newFailure(cur, at(...lerp(hi)), d.fails) ?? blocked;
    if (lo > 0) {
      const [x, z] = lerp(lo);
      setTee({ xM: x, zM: z });
    } else {
      // already at the limit: slide along it
      for (const [x, z] of [[xM, cur.tee.zM], [cur.tee.xM, zM]] as const) {
        if (x === cur.tee.xM && z === cur.tee.zM) continue;
        if (!newFailure(cur, at(x, z), d.fails)) {
          setTee({ xM: x, zM: z });
          break;
        }
      }
    }
    useDragFeedback.setState({ blockedId: reason });
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    drag.current = null;
    (e.target as unknown as Element).releasePointerCapture?.(e.pointerId);
    if (controls) controls.enabled = true;
    gl.domElement.style.cursor = 'grab';
    useDragFeedback.setState({ dragging: false });
    window.setTimeout(() => { if (!useDragFeedback.getState().dragging) useDragFeedback.setState({ blockedId: null }); }, 2200);
  };
  return {
    onPointerDown: onDown,
    onPointerMove: onMove,
    onPointerUp: onUp,
    onPointerCancel: onUp,
    onPointerOver: () => { if (!drag.current) gl.domElement.style.cursor = 'grab'; },
    onPointerOut: () => { if (!drag.current) gl.domElement.style.cursor = ''; },
  };
}
