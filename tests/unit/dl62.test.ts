import { describe, expect, it } from 'vitest';
import { defaultState } from '../../src/domain/schema';
import { computeLayout } from '../../src/domain/layout';
import { evaluate } from '../../src/domain/rules';
import { PRODUCTS } from '../../src/data/specs/products';
import { ENCLOSURES } from '../../src/data/carls';
import { selectEnclosure } from '../../src/domain/packages';
import { CLUB_ORDER, swingPose, T_FINISH, T_IMPACT, T_REST, T_TOP } from '../../src/domain/swing';

describe('DL-62', () => {
  it('ft/in is the default display unit', () => {
    expect(defaultState('N1').displayUnits).toBe('imperial');
  });

  it('the overhead sensor can hang below the ceiling, inside an enclosure, clear of the top frame', () => {
    // a deep enclosure under a high ceiling puts the sensor above the enclosure top
    let s = defaultState('N1');
    s.room = { widthM: 5, depthM: 7, heightM: 3.6 };
    const tall = ENCLOSURES.filter((e) => e.depthsIn.length > 1).sort((a, b) => b.outerHIn - a.outerHIn)[0]!;
    s = selectEnclosure(s, tall.id);
    s.enclosure = { ...s.enclosure, depthIn: Math.max(...tall.depthsIn) };
    const key = (st: typeof s) => evaluate(st, PRODUCTS.N1).checks.find((c) => c.id === 'sensor-vs-enclosure')?.messageKey;
    expect(key(s)).toBe('check.sensorVsEnclosure.failAbove');
    const L = computeLayout(s, PRODUCTS.N1);
    if (L.kind !== 'overhead' || !L.enclosure) throw new Error('layout');
    const drop = s.room.heightM - (L.enclosure.topY - L.enclosure.pipeOdM) + 0.01;
    const s2 = { ...s, sensor: { mountDropM: drop } };
    const L2 = computeLayout(s2, PRODUCTS.N1);
    if (L2.kind !== 'overhead') throw new Error('layout');
    expect(L2.sensorAnchor[1]).toBeCloseTo(s.room.heightM - drop, 6);
    expect(key(s2)).toBe('check.sensorVsEnclosure.passInside');
    // the installation height follows the sensor top, not the ceiling
    expect(L2.mountHeightFromSurfaceM).toBeCloseTo(L.mountHeightFromSurfaceM - drop, 6);
  });
});

describe('DL-62 tour-average swing', () => {
  const H = 1.75;
  const arm = (0.186 + 0.146 + 0.0225) * H;
  const v = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
  const d3 = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const dt = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const ln = (a: number[]) => Math.hypot(a[0]!, a[1]!, a[2]!);
  const nz = (a: number[]) => a.map((x) => x / ln(a));

  for (const club of CLUB_ORDER) {
    it(`${club}: head on the ball at address and impact`, () => {
      for (const t of [0, T_IMPACT]) {
        const p = swingPose(H, club, t);
        expect(ln(v(p.clubHead, [0, 0.02, 0]))).toBeLessThan(0.005);
      }
    });

    it(`${club}: arms and club stay out of the chest and head; the trail arm reaches the grip`, () => {
      for (let i = 0; i <= 200; i++) {
        const t = i / 200;
        const p = swingPose(H, club, t);
        const U = nz(p.spineAxis);
        let Ld = v(p.leadShoulder, p.trailShoulder);
        Ld = nz(v(Ld, U.map((x) => x * dt(Ld, U))));
        const F = d3(Ld, U);
        const C = p.leadShoulder.map((x, q) => (x + p.trailShoulder[q]!) / 2);
        const top = dt(v(C, p.pelvis), U);
        const pts: number[][] = [];
        const seg = (a: number[], b: number[], from: number) => {
          for (let s = from; s <= 1.0001; s += 0.1) pts.push(a.map((x, q) => x + (b[q]! - x) * s));
        };
        seg(p.leadShoulder, p.leadElbow, 0.5); seg(p.trailShoulder, p.trailElbow, 0.5);
        seg(p.leadElbow, p.leadHand, 0); seg(p.trailElbow, p.trailHand, 0);
        seg(p.gripEnd, p.clubHead, 0);
        for (const q of pts) {
          const r = v(q, p.pelvis);
          const u = dt(r, U);
          if (u > 0.05 && u < top - 0.02) expect(Math.hypot(dt(r, F) / 0.11, dt(r, Ld) / 0.16), `t=${t}`).toBeGreaterThan(0.98);
          if (t > 0.05) expect(ln(v(q, p.head)), `head t=${t}`).toBeGreaterThan(0.11 * H / 1.75);
        }
        expect(ln(v(p.trailHand, p.trailShoulder)) / arm, `trail reach t=${t}`).toBeLessThan(1.03);
        expect(p.clubHead[1]).toBeGreaterThan(0.005);
      }
    });

    it(`${club}: tall finish — spine within 8° of vertical, chest facing the target`, () => {
      for (const t of [T_FINISH, T_REST]) {
        const p = swingPose(H, club, t);
        expect((Math.acos(nz(p.spineAxis)[1]!) * 180) / Math.PI).toBeLessThan(8);
        expect((p.shoulderTurn * 180) / Math.PI).toBeGreaterThan(100);
      }
    });
  }

  it('top of the backswing: chest about 90°, pelvis about half (tour averages)', () => {
    const p = swingPose(H, 'driver', T_TOP);
    expect((-p.shoulderTurn * 180) / Math.PI).toBeGreaterThan(85);
    expect((-p.hipTurn * 180) / Math.PI).toBeGreaterThan(40);
    expect((-p.hipTurn * 180) / Math.PI).toBeLessThan(50);
    const i = swingPose(H, 'driver', T_IMPACT);
    expect((i.hipTurn * 180) / Math.PI).toBeGreaterThan(35);
    expect((i.shoulderTurn * 180) / Math.PI).toBeGreaterThan(15);
    expect(i.hipTurn).toBeGreaterThan(i.shoulderTurn);
  });
});
