import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import { evaluate } from '../../src/domain/rules';
import { defaultState } from '../../src/domain/schema';

describe('DL-71: manual projector draws the game at the screen ratio inside the 16:9 frame', () => {
  const auto = defaultState('N1');
  const A = computeLayout(auto, PRODUCTS.N1).projector!;

  it('manual at the automatic spot looks like automatic: game = screen, black bars beside it, no spill', () => {
    const s = structuredClone(auto);
    s.projector = { ...s.projector, placement: 'manual', distanceM: A.distanceM, xM: 0, lensYM: A.lens[1] };
    const L = computeLayout(s, PRODUCTS.N1);
    const P = L.projector!, sc = L.screen!;
    const gw = P.game.maxX - P.game.minX, gh = P.game.maxY - P.game.minY;
    expect(gw / gh).toBeCloseTo(sc.widthM / sc.heightM, 3); // 4:3 game, not the 16:9 frame
    expect(gw).toBeLessThan(P.image.maxX - P.image.minX - 0.1);
    const c = evaluate(s, PRODUCTS.N1).checks.find((x) => x.id === 'projector-image')!;
    expect(c.status).toBe('PASS');
  });

  it('farther than that the game overflows the screen and the check says so', () => {
    const s = structuredClone(auto);
    s.projector = { ...s.projector, placement: 'manual', distanceM: A.distanceM + 0.8, xM: 0, lensYM: A.lens[1] };
    const c = evaluate(s, PRODUCTS.N1).checks.find((x) => x.id === 'projector-image')!;
    expect(c.messageKey).toBe('check.projectorImage.spill');
  });
});
