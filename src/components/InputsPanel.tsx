import type { ReactNode } from 'react';
import { PLATE_MIN_EDGE_M } from '../domain/plate';
import { computeLayout } from '../domain/layout';
import { teeHoleLimits } from '../domain/teeHole';
import { PRODUCTS, PRODUCT_ORDER, isOverhead } from '../data/specs/products';
import type { EnclosureFamily } from '../data/carls';
import { ENCLOSURES, MATS, OFFERED_FAMILIES, PROJECTORS, enclosureById, matById, projectorById } from '../data/carls';
import { LIMITS } from '../domain/schema';
import { fillTable, resolveEquipment } from '../domain/equipment';
import { enclosureForFamily } from '../domain/packages';
import { CLUB_ORDER } from '../domain/swing';
import { inToM } from '../domain/units';
import { clampInside } from '../domain/zone-geometry';
import { useT } from '../lib/hooks';
import { usePlanner } from '../store/plannerStore';
import { LengthField, NumberField, Segmented, SelectField, SliderRow, Toggle } from './fields';
import { useState } from 'react';
import { PROJECTOR_MOUNT_GAP_M } from '../domain/equipment';
import { insideHang } from '../domain/drag';
import { SCREEN_TEE_MIN_M } from '../domain/rules';
import { SpecCard } from './SpecCard';

/** Catalog listing names with typographic marks: "4' x 9'" → "4′ × 9′". */
export const listingLabel = (s: string) => s.replace(/ x /g, ' × ').replace(/'/g, '′');

const FAMILIES: EnclosureFamily[] = OFFERED_FAMILIES;

/** Catalog values exactly as published (inches) with the converted value. Third-party products only (DL-58). */
function EquipCard({ rows }: { rows: { k: string; v: ReactNode }[] }) {
  const { t } = useT();
  return (
    <dl className="equip-card spec-list">
      {rows.map((r) => (
        <div key={r.k} className="spec-row">
          <dt>{r.k}</dt>
          <dd><span className="tabular">{r.v}</span></dd>
        </div>
      ))}
      <p className="equip-card__ref">{t('legal.thirdPartyShort')}</p>
    </dl>
  );
}

export function InputsPanel() {
  const { t, fmt } = useT();
  const s = usePlanner((st) => st.state);
  const a = usePlanner();
  const spec = PRODUCTS[s.product];
  const u = s.displayUnits;
  const eq = resolveEquipment(s);
  const enc = enclosureById(s.enclosure.model);
  const proj = projectorById(s.projector.model);
  const mat = s.mat.model === 'custom' ? null : matById(s.mat.model);
  const inch = (v: number) => fmt.inch(v);
  // published inches first, converted value on its own line
  // the chosen units first; in metric the catalog inches follow underneath
  const metric = u === 'metric';
  const dual = (main: string, sub: string) => (
    <>
      {metric ? main : sub}
      {metric && <span className="equip-card__sub">{sub}</span>}
    </>
  );
  const both = (wIn: number, hIn: number) => dual(`${fmt.len(inToM(wIn))} × ${fmt.len(inToM(hIn))}`, `${inch(wIn)} × ${inch(hIn)}`);
  const one = (vIn: number) => dual(fmt.len(inToM(vIn)), inch(vIn));

  return (
    <div className="panel-scroll">
      <div className="intro">
        <p className="intro__title">{t('hero.title')}</p>
        <p className="intro__sub">{t('hero.sub')}</p>
      </div>
      <section className="panel-section" aria-labelledby="sec-space">
        <h2 id="sec-space" className="eyebrow">{t('panel.space')}</h2>
        <LengthField label={t('field.width')} valueM={s.room.widthM} rangeM={LIMITS.roomWidthM} units={u} onChange={(widthM) => a.setRoom({ widthM })} />
        <LengthField label={t('field.depth')} valueM={s.room.depthM} rangeM={LIMITS.roomDepthM} units={u} onChange={(depthM) => a.setRoom({ depthM })} />
        <LengthField label={t('field.height')} valueM={s.room.heightM} rangeM={LIMITS.roomHeightM} units={u} stepM={0.01} onChange={(heightM) => a.setRoom({ heightM })} />
      </section>

      <section className="panel-section" aria-labelledby="sec-sensor">
        <h2 id="sec-sensor" className="eyebrow">{t('panel.sensor')}</h2>
        <Segmented
          label={t('panel.sensor')}
          size="lg"
          value={s.product}
          onChange={a.setProduct}
          options={PRODUCT_ORDER.map((id) => ({ value: id, label: PRODUCTS[id].displayName, sub: t(`sensor.${id}`) }))}
        />
        <SpecCard spec={spec} />
      </section>

      <section className="panel-section" aria-labelledby="sec-golfer">
        <h2 id="sec-golfer" className="eyebrow">{t('panel.golfer')}</h2>
        <Segmented
          label={t('field.handedness')}
          value={s.handedness}
          onChange={a.setHandedness}
          options={[{ value: 'right', label: t('field.right') }, { value: 'left', label: t('field.left') }]}
        />
        <LengthField label={t('field.golferHeight')} valueM={s.golfer.heightM} rangeM={LIMITS.golferHeightM} units={u} stepM={0.01} onChange={(heightM) => a.setGolfer({ heightM })} />
        <Segmented
          label={t('field.club')}
          value={s.golfer.club}
          onChange={(club) => a.setGolfer({ club })}
          options={CLUB_ORDER.map((c) => ({ value: c, label: t(`club.${c}`) }))}
        />
        <p className="note note--muted">{t('field.swingNote')}</p>
      </section>

      <section className="panel-section" aria-labelledby="sec-setup">
        <h2 id="sec-setup" className="eyebrow">{t('panel.setup')}</h2>
        <TeeDistanceField />
        <LengthField label={t('field.teeX')} valueM={s.tee.xM} rangeM={[-s.room.widthM / 2 + 0.1, s.room.widthM / 2 - 0.1]} units={u} onChange={(xM) => a.setTee({ xM })} />
        <Toggle label={t('field.mat')} checked={s.mat.enabled} onChange={(enabled) => a.setMat({ enabled })} />
        {s.mat.enabled && (
          <>
            <SelectField
              label={t('field.matModel')}
              value={s.mat.model}
              onChange={a.selectMat}
              groups={[
                { label: 'HotShot', options: MATS.map((m) => ({ value: m.id, label: listingLabel(m.listing) })) },
                { options: [{ value: 'custom', label: t('field.matCustom') }] },
              ]}
            />
            {mat ? (
              <EquipCard
                rows={[
                  { k: t('mat.size'), v: both(mat.wIn, mat.dIn) },
                  { k: t('mat.height'), v: one(mat.hIn) },
                ]}
              />
            ) : (
              <div className="grid-2">
                <LengthField label={t('field.matW')} valueM={s.mat.widthM} rangeM={LIMITS.matSideM} units={u} onChange={(widthM) => a.setMat({ widthM })} />
                <LengthField label={t('field.matD')} valueM={s.mat.depthM} rangeM={LIMITS.matSideM} units={u} onChange={(depthM) => a.setMat({ depthM })} />
                <LengthField label={t('field.matH')} valueM={s.mat.heightM} rangeM={LIMITS.matHeightM} units={u} stepM={0.005} onChange={(heightM) => a.setMat({ heightM })} />
              </div>
            )}
            {!mat && <TeeHoleFields />}
            <PlateTilt />
          </>
        )}
      </section>

      <section className="panel-section" aria-labelledby="sec-screen">
        <h2 id="sec-screen" className="eyebrow">{t('panel.screen')}</h2>
        {/* one family and no "None" (DL-70, DL-71): the family switch only appears if more are offered again */}
        {FAMILIES.length > 1 && (
          <Segmented
            label={t('field.encFamily')}
            value={enc ? enc.family : FAMILIES[0]!}
            onChange={(f) => a.selectEnclosure(enclosureForFamily(s, f))}
            options={FAMILIES.map((f) => ({ value: f as string, label: t(`enc.${f}`) }))}
          />
        )}
        {enc ? (
          <>
            <div className="grid-size">
              <SelectField
                label={t('field.encSize')}
                value={enc.id}
                onChange={a.selectEnclosure}
                groups={[{ options: ENCLOSURES.filter((e) => e.family === enc.family).map((e) => ({ value: e.id, label: e.aspect ? `${listingLabel(e.listing)} · ${e.aspect}` : listingLabel(e.listing) })) }]}
              />
              <SelectField
                label={t('field.encDepth')}
                value={String(s.enclosure.depthIn)}
                onChange={(v) => a.setEnclosure({ depthIn: Number(v) })}
                groups={[{ options: enc.depthsIn.map((d, i) => ({ value: String(d), label: `${enc.depthListingFt[i]}′ · ${inch(d)}` })) }]}
              />
            </div>
            <EquipCard
              rows={[
                { k: t('enc.outer'), v: both(enc.outerWIn, enc.outerHIn) },
                { k: t('enc.screen'), v: both(enc.screenWIn, enc.screenHIn) },
                ...(enc.arcWIn ? [{ k: t('enc.arc'), v: one(enc.arcWIn) }] : []),
                { k: t('enc.footprint'), v: one(Math.round((s.enclosure.depthIn + enc.rearFittingIn) * 1000) / 1000) },
              ]}
            />
            <LengthField label={t('field.screenSetback')} valueM={s.screen.setbackM} rangeM={LIMITS.screenSetbackM} units={u} stepM={0.01} onChange={(setbackM) => a.setScreen({ setbackM })} />
          </>
        ) : (
          <>
            <Toggle label={t('field.screen')} checked={s.screen.enabled} onChange={(enabled) => a.setScreen({ enabled })} />
            {s.screen.enabled && (
              <div className="grid-2">
                <LengthField label={t('field.screenW')} valueM={s.screen.widthM} rangeM={LIMITS.screenWidthM} units={u} onChange={(widthM) => a.setScreen({ widthM })} />
                <LengthField label={t('field.screenH')} valueM={s.screen.heightM} rangeM={LIMITS.screenHeightM} units={u} onChange={(heightM) => a.setScreen({ heightM })} />
                <LengthField label={t('field.screenSetback')} valueM={s.screen.setbackM} rangeM={LIMITS.screenSetbackM} units={u} onChange={(setbackM) => a.setScreen({ setbackM })} />
                <LengthField label={t('field.screenBottom')} valueM={s.screen.bottomM} rangeM={LIMITS.screenBottomM} units={u} onChange={(bottomM) => a.setScreen({ bottomM })} />
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel-section" aria-labelledby="sec-projector">
        <h2 id="sec-projector" className="eyebrow">{t('panel.projector')}</h2>
        <SelectField
          label={t('field.projectorModel')}
          value={s.projector.model}
          onChange={a.selectProjector}
          groups={[
            { options: PROJECTORS.map((p) => ({ value: p.id, label: `${p.name} · ${p.resolution === '3840 × 2160' ? '4K' : 'Full HD'}` })) },
            { options: [{ value: 'none', label: t('field.projectorNone') }] },
          ]}
        />
        {proj && (
          <>
            <Segmented
              label={t('field.projPlacement')}
              value={s.projector.placement}
              onChange={(placement) => {
                // start the manual placement from where the automatic one put the projector
                if (placement === 'manual' && eq.projector && s.projector.placement === 'auto') {
                  a.setProjector({ placement, distanceM: Math.round(eq.projector.distanceM * 1000) / 1000, xM: 0, lensYM: Math.round(eq.projector.lens[1] * 1000) / 1000 });
                } else a.setProjector({ placement });
              }}
              options={[{ value: 'auto', label: t('proj.auto') }, { value: 'manual', label: t('proj.manual') }]}
            />
            <NumberField
              label={t('field.throwRatio')}
              value={s.projector.throwRatio}
              range={[proj.throwMin, proj.throwMax]}
              step={0.01}
              onChange={(throwRatio) => a.setProjector({ throwRatio })}
            />
            {s.projector.placement === 'manual' && <ManualProjector />}
            <EquipCard
              rows={[
                { k: t('proj.range'), v: <>{`${proj.throwMin} – ${proj.throwMax}`}{proj.lensShiftV ? <span className="equip-card__sub">{t('proj.lensShift', { pct: proj.lensShiftV * 100 })}</span> : null}</> },
                ...(eq.projector
                  ? [
                      { k: t('proj.distance'), v: <>{fmt.len(eq.projector.distanceM)}<span className="equip-card__sub">{`${fmt.len(eq.projector.distanceRangeM[0])} – ${fmt.len(eq.projector.distanceRangeM[1])}`}</span></> },
                      { k: t('proj.image'), v: `${fmt.len(eq.projector.imageWM)} × ${fmt.len(eq.projector.imageHM)}` },
                      { k: t('proj.drop'), v: fmt.len(Math.max(0, eq.projector.dropM)) },
                    ]
                  : []),
              ]}
            />
          </>
        )}
        <FillTable />
      </section>

      {isOverhead(spec) && (
        <details
          className="panel-section advanced"
          onToggle={(e) => {
            const el = e.currentTarget;
            if (el.open) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
          }}
        >
          <summary className="eyebrow">{t('panel.advanced')}</summary>
          <SensorMount />
          <Toggle label={t('field.zones')} checked={s.view.layers.configZones} onChange={() => a.toggleLayer('configZones')} />
          {s.view.layers.configZones && <ZoneDesigner />}
        </details>
      )}
    </div>
  );
}

/** Tee distance from the front wall; the tee may not come closer to the screen than the safe minimum (DL-63). */
function TeeDistanceField() {
  const { t, fmt } = useT();
  const s = usePlanner((st) => st.state);
  const setTee = usePlanner((st) => st.setTee);
  const L = computeLayout(s, PRODUCTS[s.product]);
  const minZ = L.screen ? Math.ceil((L.screen.planeZ + SCREEN_TEE_MIN_M) * 1000) / 1000 : 0.1;
  const maxZ = Math.max(minZ, s.room.depthM - 0.1);
  return (
    <>
      <LengthField label={t('field.teeZ')} valueM={s.tee.zM} rangeM={[minZ, maxZ]} units={s.displayUnits} onChange={(zM) => setTee({ zM: Math.max(minZ, zM) })} />
      {L.screen && <p className="note note--muted">{t('field.teeMinNote', { min: fmt.len(SCREEN_TEE_MIN_M) })}</p>}
    </>
  );
}

/** Overhead sensor: ceiling mount, or lower on a drop rod / inside the enclosure (DL-62). */
function SensorMount() {
  const { t } = useT();
  const s = usePlanner((st) => st.state);
  const setSensor = usePlanner((st) => st.setSensor);
  const hang = insideHang(s);
  const max = LIMITS.mountDropM[1];
  return (
    <div className="sensor-mount">
      <LengthField label={t('field.sensorDrop')} valueM={s.sensor.mountDropM} rangeM={[0, max]} units={s.displayUnits} stepM={0.01} onChange={(mountDropM) => setSensor({ mountDropM })} />
      {hang && hang.fits && hang.dropM > 0.005 && hang.dropM <= max && Math.abs(hang.dropM - s.sensor.mountDropM) > 0.004 && (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSensor({ mountDropM: hang.dropM })}>{t('field.sensorInside')}</button>
      )}
      {hang && !hang.fits && <p className="note">{t('field.sensorInsideLow')}</p>}
      <p className="note note--muted">{t('field.sensorDropNote')}</p>
    </div>
  );
}

/** Manual projector placement: distance from the screen, left / right, lens height. */
function ManualProjector() {
  const { t } = useT();
  const s = usePlanner((st) => st.state);
  const setProjector = usePlanner((st) => st.setProjector);
  const proj = projectorById(s.projector.model);
  if (!proj) return null;
  const u = s.displayUnits;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const dMax = Math.max(0.5, s.room.depthM - s.screen.setbackM - inToM(proj.sizeIn.d));
  const xMax = Math.max(0.1, s.room.widthM / 2 - inToM(proj.sizeIn.w) / 2);
  const yMax = Math.max(0.5, s.room.heightM - PROJECTOR_MOUNT_GAP_M - inToM(proj.sizeIn.h) / 2);
  const dR = [0.3, r2(dMax)] as const;
  const xR = [-r2(xMax), r2(xMax)] as const;
  const yR = [0.5, Math.floor(yMax * 1000) / 1000] as const;
  return (
    <div className="manual-proj">
      <LengthField label={t('field.projDistance')} valueM={s.projector.distanceM} rangeM={dR} units={u} stepM={0.05} onChange={(distanceM) => setProjector({ distanceM })} />
      <SliderRow label={t('field.projDistance')} valueM={s.projector.distanceM} rangeM={dR} onChange={(distanceM) => setProjector({ distanceM })} />
      <LengthField label={t('field.projX')} valueM={s.projector.xM} rangeM={xR} units={u} stepM={0.05} onChange={(xM) => setProjector({ xM })} />
      <SliderRow label={t('field.projX')} valueM={s.projector.xM} rangeM={xR} onChange={(xM) => setProjector({ xM })} />
      <LengthField label={t('field.projLensY')} valueM={s.projector.lensYM} rangeM={yR} units={u} stepM={0.02} onChange={(lensYM) => setProjector({ lensYM })} />
      <SliderRow label={t('field.projLensY')} valueM={s.projector.lensYM} rangeM={yR} onChange={(lensYM) => setProjector({ lensYM })} />
      <p className="note note--muted">{t('proj.manualNote')}</p>
    </div>
  );
}

/** 3D swing plate: tilt the hitting surface (and the golfer on it) about the ball. */
/** Custom mat / swing plate: tee hole position on the plate and where that puts the sensor (DL-48). */
function TeeHoleFields() {
  const { t, fmt } = useT();
  const state = usePlanner((st) => st.state);
  const setTeeHole = usePlanner((st) => st.setTeeHole);
  const u = state.displayUnits;
  const lim = teeHoleLimits(state.mat.widthM, state.mat.depthM, { side: LIMITS.matBallOffsetM[1], fwd: LIMITS.matTeeForwardM[1] });
  const L = computeLayout(state, PRODUCTS[state.product]);
  const m = L.equipment.mat;
  const signed = (v: number) => `${v > 0.0005 ? '+' : v < -0.0005 ? '−' : ''}${fmt.len(Math.abs(v))}`;
  const side = state.handedness === 'right' ? 1 : -1;
  const sensor = L.kind === 'overhead' && m
    ? {
        fwd: signed(m.centerZ - L.lensFloorPoint[2]),
        side: signed(side * (L.lensFloorPoint[0] - m.centerX)),
        front: fmt.len(L.lensFloorPoint[2] - L.room.bounds.minZ),
        left: fmt.len(L.lensFloorPoint[0] - L.room.bounds.minX),
      }
    : null;
  return (
    <>
      <div className="grid-2 grid-2--bottom">
        <LengthField label={t('field.teeHoleSide')} valueM={state.mat.ballOffsetM} rangeM={[-lim.side, lim.side]} units={u} stepM={0.01} onChange={(ballOffsetM) => setTeeHole({ ballOffsetM })} />
        <LengthField label={t('field.teeHoleFwd')} valueM={state.mat.teeForwardM} rangeM={[-lim.fwd, lim.fwd]} units={u} stepM={0.01} onChange={(teeForwardM) => setTeeHole({ teeForwardM })} />
      </div>
      <p className="note note--muted">{t('field.teeHoleNote')}</p>
      {sensor && <p className="note">{t('field.sensorAt', sensor)}</p>}
    </>
  );
}

function PlateTilt() {
  const { t } = useT();
  const mat = usePlanner((st) => st.state.mat);
  const setMat = usePlanner((st) => st.setMat);
  const state = usePlanner((st) => st.state);
  const [open, setOpen] = useState(() => mat.pitchDeg !== 0 || mat.rollDeg !== 0);
  // the plate top may not go below the floor: stop the slope at the most the thickness allows
  const fits = (pitchDeg: number, rollDeg: number) => {
    const L = computeLayout({ ...state, mat: { ...mat, pitchDeg, rollDeg } }, PRODUCTS[state.product]);
    return !L.plateTop || L.plateTop.lowM >= PLATE_MIN_EDGE_M - 1e-9;
  };
  const clampTo = (want: number, ok: (v: number) => boolean) => {
    if (ok(want)) return want;
    let v = 0;
    const s = Math.sign(want);
    for (let k = 1; k <= Math.abs(want); k++) if (ok(s * k)) v = s * k; else break;
    return v;
  };
  const now = computeLayout(state, PRODUCTS[state.product]);
  const surfaceNow = now.hittingSurfaceY;
  const levelL = computeLayout({ ...state, mat: { ...mat, pitchDeg: 0, rollDeg: 0 } }, PRODUCTS[state.product]);
  const sensorH = now.kind === 'overhead' && levelL.kind === 'overhead' ? { now: now.mountHeightFromSurfaceM, base: levelL.mountHeightFromSurfaceM } : null;
  const surfaceLevel = levelL.hittingSurfaceY;
  const maxP = clampTo(15, (v) => fits(v, mat.rollDeg));
  const maxR = clampTo(15, (v) => fits(mat.pitchDeg, v));
  return (
    <>
      <Toggle
        label={t('field.plateTilt')}
        checked={open}
        onChange={(on) => {
          setOpen(on);
          if (!on) setMat({ pitchDeg: 0, rollDeg: 0 });
        }}
      />
      {open && (
        <>
          <div className="grid-2 grid-2--bottom">
            <NumberField label={t('field.pitch')} value={mat.pitchDeg} range={LIMITS.tiltDeg} step={1} unit="°" onChange={(v) => setMat({ pitchDeg: clampTo(Math.round(v), (x) => fits(x, mat.rollDeg)) })} />
            <NumberField label={t('field.roll')} value={mat.rollDeg} range={LIMITS.tiltDeg} step={1} unit="°" onChange={(v) => setMat({ rollDeg: clampTo(Math.round(v), (x) => fits(mat.pitchDeg, x)) })} />
          </div>
          {(mat.pitchDeg !== 0 || mat.rollDeg !== 0) && <p className="note">{t('field.tiltSurface', { now: surfaceNow, base: surfaceLevel, onAxis: Math.abs(surfaceNow - surfaceLevel) < 0.0005 ? 1 : 0 })}</p>}
          {sensorH && (mat.pitchDeg !== 0 || mat.rollDeg !== 0) && <p className="note">{t('field.tiltSensor', sensorH)}</p>}
          <p className="note note--muted">{t('field.tiltMax', { pitch: maxP, roll: maxR, thin: maxP < 5 || maxR < 5 ? (mat.model === 'custom' ? 2 : 1) : 0 })}</p>
          <p className="note note--muted">{t('field.tiltNote')}</p>
        </>
      )}
    </>
  );
}

function ZoneDesigner() {
  const { t } = useT();
  const s = usePlanner((st) => st.state);
  const setZone = usePlanner((st) => st.setZone);
  const spec = PRODUCTS[s.product];
  if (!isOverhead(spec) || (s.product !== 'N1' && s.product !== 'N2')) return null;
  const product = s.product;
  const max = { cx: 0, cz: 0, w: inToM(spec.maxArea.sideAIn), d: inToM(spec.maxArea.sideBIn) };
  const zones = product === 'N1'
    ? [{ id: 'ready' as const, rect: s.zones.N1.ready, label: t('zones.ready') }, { id: 'tee' as const, rect: s.zones.N1.tee, label: t('zones.tee') }]
    : [{ id: 'basic' as const, rect: s.zones.N2.basic, label: t('zones.basic') }, { id: 'tee' as const, rect: s.zones.N2.tee, label: t('zones.tee') }];
  const range = [-max.w, max.w] as const;
  return (
    <div className="zone-designer">
      <p className="note">{t('zones.note')}</p>
      {zones.map((z) => (
        <fieldset key={z.id} className="zone-fieldset">
          <legend>{z.label}</legend>
          <div className="grid-2">
            <LengthField label={t('zones.w')} valueM={z.rect.w} rangeM={[0.02, 1.2]} units={s.displayUnits} stepM={0.01} onChange={(w) => setZone(product, z.id, { w })} />
            <LengthField label={t('zones.d')} valueM={z.rect.d} rangeM={[0.02, 1.2]} units={s.displayUnits} stepM={0.01} onChange={(d) => setZone(product, z.id, { d })} />
            <LengthField label={t('zones.x')} valueM={z.rect.cx} rangeM={range} units={s.displayUnits} stepM={0.01} onChange={(cx) => setZone(product, z.id, { cx })} />
            <LengthField label={t('zones.z')} valueM={z.rect.cz} rangeM={range} units={s.displayUnits} stepM={0.01} onChange={(cz) => setZone(product, z.id, { cz })} />
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() => {
          const outer = zones[0]!.rect;
          const fixedOuter = clampInside(max, outer);
          setZone(product, zones[0]!.id, fixedOuter);
          // Only N2 documents a Tee ⊆ Basic rule (D11 p.13); N1 Tee Zone has no documented limit.
          if (product === 'N2') setZone(product, 'tee', clampInside(fixedOuter, zones[1]!.rect));
        }}
      >
        {t('zones.snap')}
      </button>
    </div>
  );
}

/** Reverse throw calculation for every projector: where to put the lens so the picture fills this screen (DL-68). */
function FillTable() {
  const { t, fmt } = useT();
  const s = usePlanner((st) => st.state);
  const a = usePlanner();
  const table = fillTable(s);
  if (!table) return null;
  return (
    <details className="fill-table">
      <summary className="fill-table__summary">{t('fill.title')}</summary>
      <p className="fill-table__note">{t('fill.how', { w: fmt.len(table.imageWM) })}</p>
      <table>
        <thead>
          <tr><th scope="col">{t('fill.model')}</th><th scope="col">{t('fill.ratio')}</th><th scope="col">{t('fill.lens')}</th></tr>
        </thead>
        <tbody>
          {table.rows.map((r) => {
            const sel = r.model.id === s.projector.model;
            const whole = r.usableM && r.usableM[1] >= r.rangeM[1] - 1e-6;
            return (
              <tr key={r.model.id} className={sel ? 'is-selected' : undefined}>
                <th scope="row">
                  <button type="button" className="linklike" onClick={() => a.selectProjector(r.model.id)} aria-pressed={sel}>{r.model.name}</button>
                </th>
                <td className="tabular">{`${r.model.throwMin} – ${r.model.throwMax}`}</td>
                <td className="tabular">
                  {`${fmt.len(r.rangeM[0])} – ${fmt.len(r.rangeM[1])}`}
                  <span className={`fill-table__fit fill-table__fit--${!r.usableM ? 'no' : whole ? 'yes' : 'part'}`}>
                    {!r.usableM ? t('fill.tooFar') : whole ? t('fill.fits') : t('fill.partly', { max: fmt.len(r.usableM[1]) })}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="fill-table__note">{t('prep.projectorNote')}</p>
    </details>
  );
}
