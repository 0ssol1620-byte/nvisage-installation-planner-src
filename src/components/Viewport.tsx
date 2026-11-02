import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { DimensionLine, Layout } from '../domain/layout';
import type { DomainCheck } from '../domain/rules';
import { SWING_CAUTION_M } from '../domain/rules';
import { issueAnchor, visibleIssues } from '../scene/IssueMarkers';
import { useDragFeedback } from '../scene/teeDrag';
import type { CameraPreset, LayerId } from '../domain/schema';
import type { LabelAnchor } from '../scene/LabelProjector';
import { useT } from '../lib/hooks';
import { hasWebGL2 } from '../lib/webgl';
import { usePlanner } from '../store/plannerStore';
import { PlanView2D } from './PlanView2D';
import { SCENE } from '../scene/colors';
import { cameraApi } from '../scene/cameraApi';
import { useSwingClock } from '../store/swingClock';
import { T_IMPACT, T_TOP } from '../domain/swing';

const PlannerCanvas = lazy(() => import('../scene/PlannerCanvas').then((m) => ({ default: m.PlannerCanvas })));
const WEBGL = hasWebGL2();

const PRIORITY: Record<DimensionLine['kind'], number> = { official: 0, swing: 1, info: 2, room: 3 };

/** Hide dimensions that run along the orthographic viewing axis (they would collapse to a point). */
export function visibleDims(dims: DimensionLine[], preset: CameraPreset): DimensionLine[] {
  // the ball-side swing radius reads best from above; in 3D it would crowd the mat
  if (preset === '3d') return dims.filter((d) => d.id !== 'swing-radius-front' && d.id !== 'swing-clear-front');
  const axis = preset === 'top' ? 1 : preset === 'side' ? 0 : 2;
  return dims.filter((d) => {
    const v = [d.to[0] - d.from[0], d.to[1] - d.from[1], d.to[2] - d.from[2]];
    const len = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
    return Math.abs(v[axis]!) / len < 0.5;
  });
}

/** Dimensions that belong to a requirement take its colour when it is not met. */
const DIM_CHECK: Record<string, string> = {
  'mount-height': 'sensor-mount-height', 'swing-top': 'swing-ceiling', 'screen-to-tee': 'tee-vs-screen', throw: 'projector-in-room',
};
function toned(dims: DimensionLine[], checks: DomainCheck[]): DimensionLine[] {
  return dims.map((d) => {
    if (d.id.startsWith('swing-clear-')) {
      const tone = d.valueM <= 0 ? 'FAIL' : d.valueM < SWING_CAUTION_M ? 'CAUTION' : undefined;
      return tone ? { ...d, tone } : d;
    }
    const c = DIM_CHECK[d.id] && checks.find((x) => x.id === DIM_CHECK[d.id]);
    return c && (c.status === 'FAIL' || c.status === 'CAUTION') ? { ...d, tone: c.status } : d;
  });
}

export function Viewport({ layout, checks }: { layout: Layout | null; checks: DomainCheck[] }) {
  const { t, fmt } = useT();
  const state = usePlanner((s) => s.state);
  const plan2d = usePlanner((s) => s.plan2d);
  const resetCounter = usePlanner((s) => s.cameraResetCounter);
  const { setCamera, setPlan2d, toggleLayer, resetCameraTick } = usePlanner();
  const [contextLost, setContextLost] = useState(false);
  const [, setModelKind] = useState<'preview' | 'envelope' | null>(null);
  const labelElements = useRef(new Map<string, HTMLElement>()).current;
  const show3d = WEBGL && !contextLost && !plan2d;

  const dims = useMemo(
    () => (layout && state.view.layers.dimensions ? toned(visibleDims(layout.dimensions, state.view.camera), checks) : []),
    [layout, state.view.layers.dimensions, state.view.camera, checks],
  );
  const issues = useMemo(() => (layout ? visibleIssues(checks) : []), [layout, checks]);
  const anchors: LabelAnchor[] = useMemo(
    () => [
      // problems first: their labels win the space
      ...issues.map((c) => ({ id: `issue:${c.id}`, position: issueAnchor(c), priority: -1 })),
      ...(state.view.layers.labels ? dims.map((d) => ({
        id: d.id,
        position: [(d.from[0] + d.to[0]) / 2, (d.from[1] + d.to[1]) / 2, (d.from[2] + d.to[2]) / 2] as [number, number, number],
        priority: PRIORITY[d.kind] + (d.tone ? -0.5 : 0),
      })) : []),
    ],
    [dims, issues, state.view.layers.labels],
  );
  const blockedId = useDragFeedback((s) => s.blockedId);
  const counts = { fail: checks.filter((c) => c.status === 'FAIL').length, caution: checks.filter((c) => c.status === 'CAUTION').length };
  const saveSnapshot = () => {
    const url = cameraApi.snapshot?.();
    const stage = stageRef.current;
    if (!url || !stage) return;
    const img = new Image();
    img.onload = () => {
      const r = stage.getBoundingClientRect();
      const k = img.width / Math.max(1, r.width);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      // labels live in the DOM: draw the visible ones on top of the picture
      stage.querySelectorAll<HTMLElement>('.label-layer > span').forEach((el) => {
        if (el.style.visibility === 'hidden') return;
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const x = (b.left - r.left) * k, y = (b.top - r.top) * k, w = b.width * k, h = b.height * k;
        g.fillStyle = cs.backgroundColor;
        g.strokeStyle = cs.borderTopColor;
        g.lineWidth = k;
        g.beginPath();
        g.roundRect(x, y, w, h, 6 * k);
        g.fill();
        g.stroke();
        g.fillStyle = cs.color;
        g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
        g.textBaseline = 'middle';
        g.fillText(el.textContent ?? '', x + parseFloat(cs.paddingLeft) * k, y + h / 2);
      });
      const a = document.createElement('a');
      a.href = c.toDataURL('image/png');
      a.download = `nvisage-plan-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
    };
    img.src = url;
  };

  const views: CameraPreset[] = ['3d', 'top', 'side', 'front'];
  const layers: LayerId[] = layout?.kind === 'portable'
    ? ['golfer', 'swingArc', 'beam', 'maxArea', 'footprint', 'dimensions', 'labels']
    : ['golfer', 'swingArc', 'beam', 'maxArea', 'dimensions', 'labels'];
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const on = () => setIsFull(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  return (
    <div className="viewport">
      <div className="viewport__bar" role="toolbar" aria-label={t('panel.view')}>
        <div className="seg-mini" role="group" aria-label={t('aria.camera')}>
          {views.map((v) => (
            <button key={v} type="button" disabled={!WEBGL || contextLost} aria-pressed={show3d && state.view.camera === v} onClick={() => setCamera(v)}>
              {t(`view.${v}`)}
            </button>
          ))}
          <button type="button" aria-pressed={!show3d} onClick={() => setPlan2d(true)}>{t('view.plan2d')}</button>
        </div>
        {show3d && <button type="button" className="btn btn--ghost btn--sm" onClick={resetCameraTick}>{t('view.reset')}</button>}
      </div>

      <div className="viewport__stage" ref={stageRef}>
        {!layout ? (
          <div className="stage-empty">{t('verdict.invalidInput')}</div>
        ) : show3d ? (
          <>
            <Suspense fallback={<div className="stage-empty">{t('loading.model')}</div>}>
              <PlannerCanvas
                layout={layout}
                state={state}
                dims={dims}
                anchors={anchors}
                labelElements={labelElements}
                resetCounter={resetCounter}
                onModelKind={setModelKind}
                onContextLost={() => setContextLost(true)}
                checks={checks}
              />
            </Suspense>
            <div className="label-layer" aria-label={t('layer.dimensions')}>
              {anchors.map((a) => {
                if (a.id.startsWith('issue:')) {
                  const c = issues.find((x) => `issue:${x.id}` === a.id)!;
                  return (
                    <span
                      key={a.id}
                      ref={(el) => {
                        if (el) labelElements.set(a.id, el);
                        else labelElements.delete(a.id);
                      }}
                      className={`issue-label issue-label--${c.status}`}
                    >
                      <span aria-hidden="true">{c.status === 'FAIL' ? '✕' : c.status === 'CAUTION' ? '!' : '?'}</span> {t(`issue.${c.id}`)}
                    </span>
                  );
                }
                const d = dims.find((x) => x.id === a.id)!;
                return (
                  <span
                    key={a.id}
                    ref={(el) => {
                      if (el) labelElements.set(a.id, el);
                      else labelElements.delete(a.id);
                    }}
                    className={`dim-label dim-${d.kind}${d.tone ? ` dim--${d.tone}` : ''}`}
                  >
                    {t(d.labelKey)} <span className="tabular">{fmt.len(d.valueM)}{d.valueMaxM !== undefined && `–${fmt.len(d.valueMaxM)}`}</span>
                  </span>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {(!WEBGL || contextLost) && (
              <div className="fallback-note" role="note">
                <strong>{t('fallback.title')}</strong> {t('fallback.body')}
              </div>
            )}
            <PlanView2D layout={layout} />
          </>
        )}

        {layout && show3d && (
          <div className={`issue-summary ${counts.fail ? 'issue-summary--FAIL' : counts.caution ? 'issue-summary--CAUTION' : 'issue-summary--PASS'}`} role="status">
            {counts.fail || counts.caution ? t('issues.title', counts) : t('issues.none')}
          </div>
        )}
        {blockedId && show3d && (
          <div className="drag-toast" role="alert">{t('drag.blocked', { reason: t(`issue.${blockedId}`) })}</div>
        )}
        {layout && show3d && (
          <div className="viewport__overlay">
            <div className="layer-toggles" role="group" aria-label={t('layer.legend')}>
              {layers.map((l) => {
                const sw = swatch(l, layout.kind);
                return (
                  <button key={l} type="button" className="chip" aria-pressed={state.view.layers[l]} onClick={() => toggleLayer(l)}>
                    {sw && <i className={`chip__swatch ${sw.cls ?? ''}`} style={sw.style} aria-hidden="true" />}
                    {t(`layer.${l}`)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {show3d && layout && (
          <div className="view-tools" role="group" aria-label={t('aria.camera')}>
            <button type="button" className="icon-btn" aria-label={t('view.zoomIn')} title={t('view.zoomIn')} onClick={() => cameraApi.zoom(1.2)}>+</button>
            <button type="button" className="icon-btn" aria-label={t('view.zoomOut')} title={t('view.zoomOut')} onClick={() => cameraApi.zoom(1 / 1.2)}>−</button>
            <button type="button" className="icon-btn" aria-label={t('view.snapshot')} title={t('view.snapshot')} onClick={saveSnapshot}>
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M4 8h3l1.6-2.2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.3" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t(isFull ? 'view.exitFullscreen' : 'view.fullscreenView')}
              title={t(isFull ? 'view.exitFullscreen' : 'view.fullscreenView')}
              aria-pressed={isFull}
              onClick={() => {
                const el = stageRef.current;
                if (!el) return;
                if (document.fullscreenElement) void document.exitFullscreen();
                else void el.requestFullscreen?.();
              }}
            >{isFull ? '⤡' : '⤢'}</button>
          </div>
        )}
        {show3d && layout && <SwingBar ortho={state.view.camera !== '3d'} />}
      </div>
    </div>
  );
}

/** Each layer chip doubles as its legend entry. */
function swatch(l: LayerId, kind: Layout['kind']): { cls?: string; style: React.CSSProperties } | null {
  switch (l) {
    case 'swingArc': return { cls: 'line', style: { background: `linear-gradient(90deg, #8FD3FF, ${SCENE.brand})` } };
    case 'beam': return { style: { background: 'rgba(255,243,196,.7)' } };
    case 'maxArea': return kind === 'overhead'
      ? { style: { background: SCENE.maxArea } }
      : { cls: 'dash', style: { borderColor: SCENE.maxArea, background: 'rgba(214,224,51,.18)' } };
    case 'footprint': return { cls: 'dash', style: { borderColor: SCENE.footprint } };
    default: return null;
  }
}

const PHASES = ['address', 'backswing', 'downswing', 'finish'] as const;

/** Swing playback + scrubber with the current swing phase. */
function SwingBar({ ortho }: { ortho: boolean }) {
  const { t } = useT();
  const tt = useSwingClock((s) => s.t);
  const playing = useSwingClock((s) => s.playing);
  const { play, pause, setT } = useSwingClock();
  const phase = tt < 0.1 ? 0 : tt < T_TOP ? 1 : tt < T_IMPACT ? 2 : 3;
  return (
    <div className="swing-bar">
      <button type="button" className="btn btn--primary btn--sm" onClick={playing ? pause : play}>
        {playing ? `❚❚ ${t('swing.pause')}` : `▶ ${t('swing.play')}`}
      </button>
      <input
        type="range"
        min={0}
        max={1000}
        value={Math.round(tt * 1000)}
        aria-label={t('swing.scrub')}
        onChange={(e) => setT(Number(e.target.value) / 1000)}
        className="swing-bar__range"
        style={{ ['--p' as string]: `${tt * 100}%` }}
      />
      <span className="swing-bar__tag" data-phase={phase}>{t(`swing.phase.${PHASES[phase]}`)}</span>
      <span className="swing-bar__hint">{t(ortho ? 'view.dragHintOrtho' : 'view.dragHint')}</span>
    </div>
  );
}
