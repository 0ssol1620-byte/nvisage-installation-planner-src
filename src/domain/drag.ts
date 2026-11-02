/** Tee drag rule (owner feedback 2026-11-02): a move may not make a requirement fail that is met now. */
import { PRODUCTS } from '../data/specs/products';
import { evaluate } from './rules';
import type { PlannerStateV1 } from './schema';

export const failingIds = (s: PlannerStateV1) =>
  new Set(evaluate(s, PRODUCTS[s.product]).checks.filter((c) => c.status === 'FAIL').map((c) => c.id));

/** First check that fails at `next` but not at `prev`, or null when the move keeps every met requirement. */
export function newFailure(prev: PlannerStateV1, next: PlannerStateV1, prevFails = failingIds(prev)): string | null {
  for (const id of failingIds(next)) if (!prevFails.has(id)) return id;
  return null;
}
