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

describe('DL-63 sensor follows the tee into an enclosure', () => {
  it('a low enclosure cannot take the sensor inside, and the drag says why', () => {
    // N2 sensor is 1 m in front of the tee: a deep but 9 ft class enclosure
    let s = defaultState('N2');
    s.room = { widthM: 5, depthM: 8, heightM: 2.95 };
    s = selectEnclosure(s, 'PRO-8 x 10.5');
    s.enclosure = { ...s.enclosure, depthIn: 129.5 };
    s.tee = { ...s.tee, zM: 5.0 };
    const hang = insideHang(s)!;
    expect(hang.fits).toBe(false);
    expect(moveTee(s, { ...s.tee, zM: 3.6 }).blocked).toBe('sensor-enclosure-low');
  });

  it('a tall enclosure: the sensor hangs inside (below the frame, within the mount range) and back out', () => {
    let s = defaultState('N1');
    s.room = { widthM: 5.5, depthM: 8, heightM: 3.3 };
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
    const back = moveTee(inside, { ...s.tee, zM: 4.6 });
    expect(back.state?.sensor.mountDropM ?? -1).toBeGreaterThanOrEqual(0);
    expect(back.blocked).toBeNull();
  });
});
