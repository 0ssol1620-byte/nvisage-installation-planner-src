import { describe, expect, it } from 'vitest';
import { defaultState, parseSharedState, serializeState } from '../../src/domain/schema';

const SHARE_PREFIX = 'v2.';
const enc = (o: object) => SHARE_PREFIX + btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('DL-67 units default', () => {
  it('a link written before ft/in became the default (u:0) opens in ft/in', () => {
    const s = defaultState('N1');
    s.displayUnits = 'metric';
    const payload = JSON.parse(atob(serializeState(s).slice(SHARE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')));
    delete payload.un;
    payload.u = 0;
    const r = parseSharedState(enc(payload));
    expect(r.ok && r.state.displayUnits).toBe('imperial');
  });
  it('an explicit switch to metres still round-trips', () => {
    const s = defaultState('N1');
    s.displayUnits = 'metric';
    const r = parseSharedState(serializeState(s));
    expect(r.ok && r.state.displayUnits).toBe('metric');
  });
});
