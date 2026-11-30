import { describe, expect, it } from 'vitest';
import { defaultState } from '../../src/domain/schema';
import { computeLayout } from '../../src/domain/layout';
import { evaluate, SCREEN_TEE_MIN_M } from '../../src/domain/rules';
import { PRODUCTS, PRODUCT_ORDER } from '../../src/data/specs/products';
import { selectEnclosure } from '../../src/domain/packages';
import { insideHang, moveTee } from '../../src/domain/drag';

const check = (s: ReturnType<typeof defaultState>, id: string) => evaluate(s, PRODUCTS[s.product]).checks.find((c) => c.id === id)!;

describe('DL-63 screen → tee minimum', () => {
  it('is 3 m, a safety recommendation; the default room keeps it for every product', () => {
    expect(SCREEN_TEE_MIN_M).toBe(3);
    for (const p of PRODUCT_ORDER) {
      const s = defaultState(p);
      expect(check(s, 'tee-vs-screen').status).toBe('PASS');
    }
  });

  it('closer than 3 m fails, and the tee cannot be dragged there', () => {
    const s = defaultState('N1');
    const screenZ = computeLayout(s, PRODUCTS.N1).screen!.planeZ;
    const close = { ...s, tee: { ...s.tee, zM: screenZ + 2.9 } };
    const c = check(close, 'tee-vs-screen');
    expect(c.status).toBe('FAIL');
    expect(c.messageKey).toBe('check.teeVsScreen.failClose');
    expect(check({ ...s, tee: { ...s.tee, zM: screenZ + 3.0 } }, 'tee-vs-screen').status).toBe('PASS');
    expect(moveTee(s, { ...s.tee, zM: screenZ + 2.9 }).blocked).toBe('tee-vs-screen');
  });
});

describe('DL-63/64 sensor and enclosure', () => {
  it('on the ceiling above an enclosure is installable (top left open under the sensor)', () => {
    let s = defaultState('N2');
    s.room = { widthM: 5, depthM: 8, heightM: 2.95 };
    s = selectEnclosure(s, 'CURVED-9 x 14');
    s.enclosure = { ...s.enclosure, depthIn: 105.5 };
    s.tee = { ...s.tee, zM: 3.55 };
    expect(check(s, 'sensor-vs-enclosure').messageKey).toBe('check.sensorVsEnclosure.passAbove');
    expect(check(s, 'sensor-vs-enclosure').status).toBe('PASS');
    expect(insideHang(s)!.fits).toBe(false); // a 9 ft enclosure is too low to hang it inside
  });

  it('a sensor that would touch the top frame hangs inside a tall enclosure, within the mount range', () => {
    let s = defaultState('N1');
    s.room = { widthM: 5.5, depthM: 8, heightM: 3.18 };
    s = selectEnclosure(s, 'PRO-10 x 13');
    s.enclosure = { ...s.enclosure, depthIn: 129.5 };
    s.tee = { ...s.tee, zM: 4.6 };
    expect(check(s, 'sensor-vs-enclosure').status).toBe('PASS');
    const r = moveTee(s, { ...s.tee, zM: 3.6 });
    expect(r.blocked).toBeNull();
    const inside = r.state!;
    expect(inside.sensor.mountDropM).toBeGreaterThan(0);
    expect(check(inside, 'sensor-vs-enclosure').messageKey).toBe('check.sensorVsEnclosure.passInside');
    expect(check(inside, 'sensor-mount-height').status).toBe('PASS');
    expect(moveTee(inside, { ...s.tee, zM: 4.6 }).blocked).toBeNull();
  });
});
