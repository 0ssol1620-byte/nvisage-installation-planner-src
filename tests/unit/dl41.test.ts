import { beforeEach, describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../src/data/specs/products';
import { computeLayout } from '../../src/domain/layout';
import { evaluate } from '../../src/domain/rules';
import { defaultState, parseSharedState, serializeState } from '../../src/domain/schema';
import { toWorld } from '../../src/domain/swing';
import { newFailure } from '../../src/domain/drag';
import { usePlanner } from '../../src/store/plannerStore';

const check = (s: ReturnType<typeof defaultState>, id: string) => evaluate(s, PRODUCTS[s.product]).checks.find((c) => c.id === id);

describe('manual projector placement (DL-41)', () => {
  it('image size follows distance / throw ratio and is centred on the lens left/right', () => {
    const s = defaultState('N1');
    s.projector = { ...s.projector, placement: 'manual', distanceM: 3.0, xM: 0.4, lensYM: 2.5 };
    const P = computeLayout(s, PRODUCTS.N1).projector!;
    expect(P.imageWM).toBeCloseTo(3.0 / 0.83, 9);
    expect(P.imageHM).toBeCloseTo(3.0 / 0.83 / (16 / 9), 9);
    expect((P.image.minX + P.image.maxX) / 2).toBeCloseTo(0.4, 9);
    // AK700ST: 102.5 % offset, no lens shift — the image top sits 2.5 % of its height below the lens
    expect(P.image.maxY).toBeCloseTo(2.5 - 0.025 * P.imageHM, 9);
  });

  it('the image check passes when it fills the screen and flags a small or off-screen image', () => {
    const s = defaultState('N1');
    expect(check(s, 'projector-image')?.status).toBe('PASS');
    s.projector = { ...s.projector, placement: 'manual', distanceM: 2.0, xM: 0, lensYM: 2.5 };
    const c = check(s, 'projector-image')!;
    expect(c.status).toBe('CAUTION');
    expect(c.messageKey).toBe('check.projectorImage.small');
    s.projector.xM = 5; // far to the side: misses the screen
    s.room.widthM = 12;
    expect(check(s, 'projector-image')?.status).toBe('FAIL');
  });

  it('survives a share link', () => {
    const s = defaultState('N2');
    s.projector = { ...s.projector, placement: 'manual', distanceM: 3.4, xM: -0.2, lensYM: 2.4 };
    s.mat = { ...s.mat, pitchDeg: 5, rollDeg: -3 };
    const r = parseSharedState(serializeState(s));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.projector).toEqual(s.projector);
    expect([r.state.mat.pitchDeg, r.state.mat.rollDeg]).toEqual([5, -3]);
  });
});

describe('swing radius toward the walls (DL-41)', () => {
  it('back-side radius + clearance reach the wall', () => {
    const s = defaultState('N1');
    s.enclosure.model = 'none';
    const L = computeLayout(s, PRODUCTS.N1);
    const r = L.dimensions.find((d) => d.id === 'swing-radius-back')!;
    const c = L.dimensions.find((d) => d.id === 'swing-clear-back')!;
    // right-handed: the golfer's back faces −X
    expect(L.golfer.centre[0] - r.valueM - c.valueM).toBeCloseTo(-s.room.widthM / 2, 9);
    const rear = L.dimensions.find((d) => d.id === 'swing-clear-rear')!;
    expect(rear.to[2]).toBe(s.room.depthM);
    expect(L.golfer.reach.back.radiusM).toBeGreaterThan(0.5);
  });
});

describe('3D swing plate tilt (DL-41)', () => {
  it('pitch + raises the target side, roll + raises the ball side, mirrored for left-handers', () => {
    const o: [number, number, number] = [0, 0, 0];
    expect(toWorld([0, 0, -1], { origin: o, handed: 'right', pitchDeg: 10 })[1]).toBeCloseTo(Math.sin(Math.PI / 18), 9);
    expect(toWorld([1, 0, 0], { origin: o, handed: 'right', rollDeg: 10 })[1]).toBeCloseTo(Math.sin(Math.PI / 18), 9);
    expect(toWorld([1, 0, 0], { origin: o, handed: 'left', rollDeg: 10 })[1]).toBeCloseTo(Math.sin(Math.PI / 18), 9);
  });

  it('a tilted plate is reported as not verified', () => {
    const s = defaultState('N2');
    expect(check(s, 'surface-tilt')).toBeUndefined();
    s.mat.pitchDeg = 6;
    expect(check(s, 'surface-tilt')?.status).toBe('NOT_VERIFIED');
  });
});

describe('drag rule (DL-41)', () => {
  it('refuses a move that makes a met requirement fail, allows moves that keep them', () => {
    const s = defaultState('N1');
    expect(newFailure(s, { ...s, tee: { xM: 0.1, zM: s.tee.zM } })).toBeNull();
    // toward the left wall until the backswing hits it
    expect(newFailure(s, { ...s, tee: { xM: -1.2, zM: s.tee.zM } })).not.toBeNull();
  });
});

describe('undo / redo', () => {
  beforeEach(() => usePlanner.setState({ state: defaultState('N1'), past: [], future: [] }));
  it('steps back and forward through edits', async () => {
    usePlanner.getState().setRoom({ widthM: 5 });
    await new Promise((r) => setTimeout(r, 650));
    usePlanner.getState().setRoom({ widthM: 5.5 });
    usePlanner.getState().undo();
    expect(usePlanner.getState().state.room.widthM).toBe(5);
    usePlanner.getState().undo();
    expect(usePlanner.getState().state.room.widthM).toBe(4.5);
    usePlanner.getState().redo();
    expect(usePlanner.getState().state.room.widthM).toBe(5);
  });
});
