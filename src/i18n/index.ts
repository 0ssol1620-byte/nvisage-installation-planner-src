/**
 * Customer copy (blueprint §14.3). English only since DL-57 (global customers).
 * Banned in customer copy (Appendix B-7): guaranteed, 100% safe, certified, fully compatible.
 * tests/unit/i18n.test.ts enforces this.
 */
import { en } from './en';

export type Fmt = { len: (m: number) => string; inch: (v: number | string) => string };
export type Msg = string | ((p: Record<string, number | string>, f: Fmt) => string);
export type Messages = Record<string, Msg>;

export const MESSAGES: Record<'en', Messages> = { en };

export function translate(locale: 'en', key: string, params: Record<string, number | string> = {}, fmt: Fmt): string {
  const m = MESSAGES[locale][key];
  if (m === undefined) return key;
  return typeof m === 'function' ? m(params, fmt) : m;
}
