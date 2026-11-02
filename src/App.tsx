import { useEffect, useState } from 'react';
import { InputsPanel } from './components/InputsPanel';
import { ResultsPanel } from './components/ResultsPanel';
import { Viewport } from './components/Viewport';
import { Segmented } from './components/fields';
import { useEvaluation, useT } from './lib/hooks';
import { startUrlSync, usePlanner } from './store/plannerStore';
import logoUrl from './assets/nvisage-logo-white-green.png';

type MobileTab = 'space' | 'view' | 'results';

export function App() {
  const { t, locale } = useT();
  const { layout, checks, verdict } = useEvaluation();
  const units = usePlanner((s) => s.state.displayUnits);
  const { setUnits, setLocale } = usePlanner();
  const notice = usePlanner((s) => s.shareNotice);
  const [tab, setTab] = useState<MobileTab>('view');
  const [dismissed, setDismissed] = useState(false);
  const { undo, redo } = usePlanner();
  const canUndo = usePlanner((s) => s.past.length > 0);
  const canRedo = usePlanner((s) => s.future.length > 0);
  const [appFull, setAppFull] = useState(false);

  useEffect(() => startUrlSync(), []);
  useEffect(() => {
    const on = () => setAppFull(document.fullscreenElement === document.documentElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  // Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo — not while typing in a field
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo, redo]);
  const toggleAppFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <div className={`app app--tab-${tab}`}>
      <header className="topbar">
        <div className="topbar__brand">
          <img src={logoUrl} alt="NVISAGE" width={122} height={36} className="topbar__logo" />
          <span className="topbar__sep" aria-hidden="true" />
          <h1 className="topbar__title">{t('app.title')}</h1>
        </div>
        <div className="topbar__tools">
          <div className="history" role="group" aria-label={t('app.undo')}>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!canUndo} onClick={undo} title={`${t('app.undo')} (Ctrl+Z)`}>↶ {t('app.undo')}</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!canRedo} onClick={redo} title={`${t('app.redo')} (Ctrl+Shift+Z)`}>↷ {t('app.redo')}</button>
          </div>
          <button type="button" className="btn btn--ghost btn--sm topbar__full" aria-pressed={appFull} onClick={toggleAppFull}>
            {appFull ? '⤡' : '⤢'} {t(appFull ? 'app.exitFullscreen' : 'app.fullscreen')}
          </button>
          <Segmented label={t('aria.units')} value={units} onChange={setUnits} options={[{ value: 'metric', label: t('units.metric') }, { value: 'imperial', label: t('units.imperial') }]} />
          <Segmented label={t('aria.language')} value={locale} onChange={setLocale} options={[{ value: 'en', label: 'EN' }, { value: 'ko', label: 'KO' }]} />
        </div>
      </header>

      {notice && !dismissed && (
        <div className={`notice notice--${notice}`} role="status">
          {t(notice === 'loaded' ? 'share.loaded' : 'share.invalid')}
          <button type="button" className="linkish" onClick={() => setDismissed(true)} aria-label={t('aria.dismiss')}>✕</button>
        </div>
      )}

      <main className="workspace">
        <aside className="col col--inputs" aria-label={t('panel.space')}>
          <InputsPanel />
        </aside>
        <section className="col col--view" aria-label={t('panel.view')}>
          <Viewport layout={layout} checks={checks} />
        </section>
        <aside className="col col--results" aria-label={t('panel.results')}>
          <ResultsPanel checks={checks} verdict={verdict} />
        </aside>
      </main>

      <nav className="mobile-tabs" aria-label={t('aria.sections')}>
        {(['space', 'view', 'results'] as MobileTab[]).map((k) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {t(`tab.${k}`)}
            {k === 'results' && verdict.counts.FAIL > 0 && <span className="dot" aria-label={`${verdict.counts.FAIL} ${t('status.FAIL')}`} />}
          </button>
        ))}
      </nav>
    </div>
  );
}
