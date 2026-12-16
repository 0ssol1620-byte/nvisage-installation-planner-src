import { useState } from 'react';
import type { DomainCheck, DomainStatus, Verdict } from '../domain/rules';
import { useT } from '../lib/hooks';
import { usePlanner } from '../store/plannerStore';
import { serializeState } from '../domain/schema';
import { cameraApi } from '../scene/cameraApi';
import { useSwingClock } from '../store/swingClock';
import { PRODUCTS } from '../data/specs/products';
import { enclosureById, matById, projectorById } from '../data/carls';
import { computeLayout } from '../domain/layout';

const ICON: Record<DomainStatus, string> = { PASS: '✓', CAUTION: '!', FAIL: '✕', NOT_VERIFIED: '?', NOT_EVALUATED: '–' };

export function StatusBadge({ status }: { status: DomainStatus }) {
  const { t } = useT();
  return (
    <span className={`badge badge--${status}`}>
      <span aria-hidden="true" className="badge__icon">{ICON[status]}</span>
      {t(`status.${status}`)}
    </span>
  );
}

export function ResultsPanel({ checks, verdict }: { checks: DomainCheck[]; verdict: Verdict }) {
  const { t } = useT();
  const headTone = verdict.counts.FAIL > 0 || verdict.headlineKey === 'verdict.invalidInput' ? 'FAIL' : verdict.counts.CAUTION > 0 || verdict.counts.NOT_VERIFIED > 0 ? 'NOT_VERIFIED' : 'PASS';
  // items that need attention first; requirements met are collapsed into one row
  const issues = checks.filter((c) => c.status !== 'PASS');
  const passed = checks.filter((c) => c.status === 'PASS');
  return (
    <div className="panel-scroll" aria-live="polite">
      <section className="panel-section">
        <h2 className="eyebrow">{t('panel.results')}</h2>
        <div className={`verdict verdict--${headTone}`}>
          <p className="verdict__title">{t(verdict.headlineKey)}</p>
          <ul className="verdict__counts" aria-label={t('aria.summary')}>
            {(['FAIL', 'CAUTION', 'NOT_VERIFIED', 'NOT_EVALUATED', 'PASS'] as DomainStatus[]).map((s) =>
              verdict.counts[s] ? (
                <li key={s} className={`count count--${s}`}>
                  <span className="tabular">{verdict.counts[s]}</span> {t(`status.${s}`)}
                </li>
              ) : null,
            )}
          </ul>
        </div>
        {issues.length > 0 && (
          <ol className="checks">
            {issues.map((c) => <CheckRow key={c.id} check={c} />)}
          </ol>
        )}
        {passed.length > 0 && (
          // open when there is nothing else to show; re-keyed so it re-opens/closes as the verdict changes
          <details className="passed" key={issues.length === 0 ? 'all' : 'some'} open={issues.length === 0}>
            <summary className="passed__summary">
              <span className="passed__open">{t('results.passed', { n: passed.length })}</span>
              <span className="passed__close">{t('results.passedHide')}</span>
            </summary>
            <ol className="checks checks--compact">
              {passed.map((c) => <CheckRow key={c.id} check={c} compact />)}
            </ol>
          </details>
        )}
      </section>
      <BeforeInstall />
      <section className="panel-section">
        <div className="share-actions">
          <ShareButton />
          <SummaryButton checks={checks} verdictKey={verdict.headlineKey} />
        </div>
        <p className="disclaimer">{t('verdict.disclaimer')}</p>
        <p className="disclaimer">{t('legal.thirdParty')}</p>
        <p className="disclaimer">
          {t('legal.trademarks')}{' '}
          <a href="THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener noreferrer">{t('legal.licenses')}</a>
        </p>
        <p className="disclaimer">{t('legal.copyright')}</p>
      </section>
    </div>
  );
}

const SITE_ITEMS: Record<string, string[]> = {
  'NEO-E': ['mirror', 'ir', 'sun', 'view', 'surface', 'steady'],
  N1: ['mirror', 'ir', 'sun', 'view', 'surface'],
  N2: ['mirror', 'ir', 'sun', 'view', 'surface'],
};
// every point of N1/N2 Installation Guide 2.1.1 (identical in both), in the guide's order
const CEILING_ITEMS = ['structure', 'fasteners', 'people', 'impact', 'bracket', 'modify', 'space'];

/** Site checklist, ceiling-mount safety and the projector note (DL-68). The ticks are not saved. */
function BeforeInstall() {
  const { t } = useT();
  const product = usePlanner((s) => s.state.product);
  const projector = usePlanner((s) => s.state.projector.model !== 'none' && s.state.screen.enabled);
  const items = SITE_ITEMS[product] ?? SITE_ITEMS.N1!;
  const [done, setDone] = useState<Record<string, boolean>>({});
  const n = items.filter((k) => done[k]).length;
  const overhead = product === 'N1' || product === 'N2';
  return (
    <section className="panel-section prep">
      <h2 className="eyebrow">{t('prep.title')}</h2>
      <details className="prep__block" open>
        <summary className="prep__summary">
          <span>{t('prep.site')}</span>
          <span className={`prep__count${n === items.length ? ' prep__count--done' : ''}`}>{t('prep.siteCount', { done: n, n: items.length })}</span>
        </summary>
        <ul className="prep__list">
          {items.map((k) => (
            <li key={k}>
              <label className="prep__item">
                <input type="checkbox" checked={!!done[k]} onChange={(e) => setDone((d) => ({ ...d, [k]: e.target.checked }))} />
                <span>{t(`prep.site.${k}`)}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="prep__source">{t('prep.siteSource', { name: product })}</p>
      </details>
      {overhead && (
        <details className="prep__block" open>
          <summary className="prep__summary"><span>{t('prep.ceiling')}</span></summary>
          <ul className="prep__list prep__list--bullets">
            {CEILING_ITEMS.map((k) => <li key={k}>{t(`prep.ceiling.${k}`)}</li>)}
          </ul>
          <p className="prep__source">{t('prep.ceilingSource', { name: product })}</p>
        </details>
      )}
      {projector && (
        <details className="prep__block" open>
          <summary className="prep__summary"><span>{t('prep.projector')}</span></summary>
          <p className="prep__text">{t('prep.projectorNote')}</p>
        </details>
      )}
    </section>
  );
}

function CheckRow({ check, compact = false }: { check: DomainCheck; compact?: boolean }) {
  const { t } = useT();
  const msg = t(check.messageKey, check.params?.club ? { ...check.params, club: t(`club.${check.params.club}`) } : check.params);
  if (compact) {
    return (
      <li className="check check--compact">
        <span aria-hidden="true" className="check__tick">✓</span>
        <span>
          <span className="check__cat">{t(`cat.${check.category}`)}</span>
          <span className="check__msg">{msg}</span>
        </span>
      </li>
    );
  }
  return (
    <li className={`check check--${check.status}`}>
      <div className="check__head">
        <span className="check__cat">{t(`cat.${check.category}`)}</span>
        <StatusBadge status={check.status} />
      </div>
      <p className="check__msg">{msg}</p>
    </li>
  );
}

function ShareButton() {
  const { t } = useT();
  const state = usePlanner((s) => s.state);
  const plan2d = usePlanner((s) => s.plan2d);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="share">
      <button
        type="button"
        className="btn btn--primary"
        onClick={async () => {
          // everything on screen at the moment of the click: the design, layers, 2D plan, swing frame, 3D camera (DL-68)
          const cam = !plan2d && state.view.camera === '3d' ? cameraApi.pose?.() ?? undefined : undefined;
          const url = new URL(window.location.href);
          url.search = '';
          url.hash = `s=${serializeState(state, { plan2d, swingT: useSwingClock.getState().t, cam })}`;
          try {
            await navigator.clipboard.writeText(url.toString());
            setMsg(t('share.copied'));
          } catch {
            setMsg(t('share.failed'));
          }
          window.setTimeout(() => setMsg(null), 2500);
        }}
      >
        {t('share.copy')}
      </button>
      <span className="share__msg" role="status">{msg}</span>
    </div>
  );
}

/** Plain-text build summary for e-mail / chat: equipment, positions and what still needs attention. */
function SummaryButton({ checks, verdictKey }: { checks: DomainCheck[]; verdictKey: string }) {
  const { t, fmt } = useT();
  const s = usePlanner((st) => st.state);
  const [msg, setMsg] = useState<string | null>(null);
  const build = () => {
    const spec = PRODUCTS[s.product];
    const L = computeLayout(s, spec);
    const enc = enclosureById(s.enclosure.model);
    const mat = s.mat.model === 'custom' ? null : matById(s.mat.model);
    const pj = projectorById(s.projector.model);
    const P = L.projector;
    const lines = [
      t('summary.title'),
      '',
      `${t('panel.space')}: ${fmt.len(s.room.widthM)} × ${fmt.len(s.room.depthM)} × ${fmt.len(s.room.heightM)}`,
      `${t('panel.sensor')}: ${spec.displayName}`,
      `${t('panel.screen')}: ${enc ? `${enc.family} ${enc.listing}` : t('field.encNone')}`,
      `${t('field.mat')}: ${s.mat.enabled ? (mat ? mat.listing : `${fmt.len(s.mat.widthM)} × ${fmt.len(s.mat.depthM)} × ${fmt.len(s.mat.heightM)}`) : '—'}${s.mat.pitchDeg || s.mat.rollDeg ? ` (${s.mat.pitchDeg}° / ${s.mat.rollDeg}°)` : ''}`,
      `${t('panel.projector')}: ${pj ? `${pj.name} · ${t('field.throwRatio')} ${s.projector.throwRatio}` : '—'}${P ? ` · ${t('proj.distance')} ${fmt.len(P.distanceM)} · ${t('proj.image')} ${fmt.len(P.imageWM)} × ${fmt.len(P.imageHM)}` : ''}`,
      `${t('dim.screenToTee')}: ${L.screen ? fmt.len(s.tee.zM - L.screen.planeZ) : '—'} · ${t('field.teeX')}: ${fmt.len(s.tee.xM)}`,
      `${t('panel.golfer')}: ${fmt.len(s.golfer.heightM)} · ${t(`club.${s.golfer.club}`)} · ${t(`field.${s.handedness}`)}`,
      '',
      t(verdictKey),
      ...checks.filter((c) => c.status !== 'PASS' && c.status !== 'NOT_EVALUATED').map((c) => `- [${t(`status.${c.status}`)}] ${t(c.messageKey, c.params?.club ? { ...c.params, club: t(`club.${c.params.club}`) } : c.params)}`),
      '',
      window.location.href,
    ];
    return lines.join('\n');
  };
  return (
    <div className="share">
      <button
        type="button"
        className="btn btn--ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(build());
            setMsg(t('share.summaryCopied'));
          } catch {
            setMsg(t('share.failed'));
          }
          window.setTimeout(() => setMsg(null), 2500);
        }}
      >
        {t('share.summary')}
      </button>
      <span className="share__msg" role="status">{msg}</span>
    </div>
  );
}
