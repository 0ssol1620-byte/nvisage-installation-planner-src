/** Tee drag rule (owner feedback 2026-11-02): a move may not make a requirement fail that is met now. */
import { PRODUCTS, isOverhead } from '../data/specs/products';
import { computeLayout } from './layout';
import { evaluate } from './rules';
import { inToM } from './units';
import type { PlannerStateV1 } from './schema';

export const failingIds = (s: PlannerStateV1) =>
  new Set(evaluate(s, PRODUCTS[s.product]).checks.filter((c) => c.status === 'FAIL').map((c) => c.id));

/** First check that fails at `next` but not at `prev`, or null when the move keeps every met requirement. */
export function newFailure(prev: PlannerStateV1, next: PlannerStateV1, prevFails = failingIds(prev)): string | null {
  for (const id of failingIds(next)) if (!prevFails.has(id)) return id;
  return null;
}

/**
 * N1/N2 inside an enclosure (DL-63): the drop that hangs the sensor inside — 1 cm under the enclosure's top
 * frame bars, but no higher than the maximum installation height (hitting surface → top of the sensor) — in
 * whole cm, and whether the installation height there is inside the published range (a low enclosure leaves
 * the sensor below the minimum). Null without an overhead sensor or an enclosure.
 */
export function insideHang(s: PlannerStateV1): { dropM: number; fits: boolean } | null {
  const spec = PRODUCTS[s.product];
  if (!isOverhead(spec)) return null;
  const L = computeLayout({ ...s, sensor: { ...s.sensor, mountDropM: 0 } }, spec);
  const enc = L.enclosure;
  if (!enc || L.kind !== 'overhead') return null;
  const surfaceY = L.mountHeightFromFloorM - L.mountHeightFromSurfaceM;
  const top = Math.min(enc.topY - enc.pipeOdM - 0.01, surfaceY + inToM(spec.mountHeightIn.max) - 0.005);
  const dropM = Math.max(0, Math.ceil((s.room.heightM - top) * 100) / 100);
  const at = { ...s, sensor: { ...s.sensor, mountDropM: dropM } };
  const fits = evaluate(at, spec).checks.find((c) => c.id === 'sensor-mount-height')?.status === 'PASS';
  return { dropM, fits };
}

/**
 * A tee move, letting the overhead sensor follow it in or out of an enclosure: when the sensor would end up on
 * the enclosure roof it hangs inside (if the enclosure is tall enough), and back on the ceiling once it is out.
 * Returns the state to apply, or the check that blocks the move (with a clearer reason when the enclosure is
 * too low to take the sensor inside).
 */
export function moveTee(cur: PlannerStateV1, tee: PlannerStateV1['tee'], prevFails = failingIds(cur)): { state: PlannerStateV1; blocked: null } | { state: null; blocked: string } {
  const base = { ...cur, tee };
  const first = newFailure(cur, base, prevFails);
  if (!first) return { state: base, blocked: null };
  if (first !== 'sensor-vs-enclosure' && first !== 'sensor-mount-height') return { state: null, blocked: first };
  const tries: PlannerStateV1[] = [];
  const hang = insideHang(base);
  if (first === 'sensor-vs-enclosure' && hang?.fits && Math.abs(hang.dropM - cur.sensor.mountDropM) > 0.004) tries.push({ ...base, sensor: { ...cur.sensor, mountDropM: hang.dropM } });
  if (cur.sensor.mountDropM > 0) tries.push({ ...base, sensor: { ...cur.sensor, mountDropM: 0 } });
  for (const st of tries) if (!newFailure(cur, st, prevFails)) return { state: st, blocked: null };
  return { state: null, blocked: first === 'sensor-vs-enclosure' && hang && !hang.fits ? 'sensor-enclosure-low' : first };
}
