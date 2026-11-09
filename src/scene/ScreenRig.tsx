import { Line } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Layout, Vec3 } from '../domain/layout';
import type { ScreenMaterialId } from '../data/carls';
import screenUrl from '../assets/screens/murlie-screen.jpg';
import { useSwingClock } from '../store/swingClock';
import { OCCLUDER_LAYER } from './RiggedGolfer';

/** MURLIE software screenshot (MURLIE Marketing Assets / Murlie1.png), 1800 × 944. */
const IMAGE_ASPECT = 1800 / 944;

/**
 * The game picture in a w:h frame (the projector's 16:9 picture, or the screen when the software masks to it):
 * the whole screenshot fitted inside (contain: never stretched), black around it. Where the frame lands on the screen decides what the golfer sees — a frame
 * larger than the screen loses its edges, a smaller one leaves the screen dark around it. A resized canvas
 * needs a new texture (WebGL texture storage is fixed at first upload). Loads without suspending the canvas.
 */
function useContentTexture(url: string, w: number, h: number) {
  const invalidate = useThree((s) => s.invalidate);
  const img = useMemo(() => {
    const i = new Image();
    i.src = url;
    return i;
  }, [url]);
  const aspect = Math.round((w / Math.max(h, 1e-3)) * 1000) / 1000;
  const tex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = aspect >= 1 ? 2048 : Math.max(16, Math.round(2048 * aspect));
    canvas.height = aspect >= 1 ? Math.max(16, Math.round(2048 / aspect)) : 2048;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [aspect]);
  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    const canvas = tex.image as HTMLCanvasElement;
    const draw = () => {
      const g = canvas.getContext('2d')!;
      g.fillStyle = '#000000';
      g.fillRect(0, 0, canvas.width, canvas.height);
      if (img.complete && img.naturalWidth) {
        const k = Math.min(canvas.width / IMAGE_ASPECT, canvas.height);
        const iw = k * IMAGE_ASPECT;
        g.drawImage(img, (canvas.width - iw) / 2, (canvas.height - k) / 2, iw, k);
      }
      tex.needsUpdate = true;
      invalidate();
    };
    draw();
    img.addEventListener('load', draw);
    return () => img.removeEventListener('load', draw);
  }, [img, tex, invalidate]);
  return tex;
}

/** Lit: projected image, slightly darker on the high-contrast gray fabric. Bare: fabric with the projector off. */
const FABRIC: Record<ScreenMaterialId, { lit: string; bare: string }> = {
  standard: { lit: '#F4F4F2', bare: '#CFD1CD' },
  preferred: { lit: '#F8F8F6', bare: '#D5D7D3' },
  premium: { lit: '#FFFFFF', bare: '#DADCD8' },
  gray: { lit: '#C9CCCC', bare: '#8C9090' },
};

// ---------------------------------------------------------------------------- projector light + shadow

/**
 * The projector is a camera at the lens with an off-axis frustum through the projected image. Its depth
 * pass (golfer, club, sensor: OCCLUDER_LAYER) tells the screen where the light is blocked — the shadow the
 * golfer casts on the picture.
 */
const SHADOW_W = 1024;
const SHADOW_H = 576;
const pass = {
  rt: null as THREE.WebGLRenderTarget | null,
  cam: new THREE.PerspectiveCamera(),
  vp: new THREE.Matrix4(),
};
function shadowTarget(): THREE.WebGLRenderTarget {
  if (!pass.rt) {
    const depthTexture = new THREE.DepthTexture(SHADOW_W, SHADOW_H);
    pass.rt = new THREE.WebGLRenderTarget(SHADOW_W, SHADOW_H, { depthTexture, depthBuffer: true });
  }
  return pass.rt;
}
function aimProjector(P: NonNullable<Layout['projector']>) {
  const cam = pass.cam;
  const [lx, ly, lz] = P.lens;
  const d = Math.max(0.05, lz - P.corners[0][2]);
  const n = 0.05;
  const im = P.image;
  cam.position.set(lx, ly, lz);
  cam.quaternion.identity(); // looks down −Z, toward the screen
  cam.updateMatrixWorld(true);
  cam.projectionMatrix.makePerspective(((im.minX - lx) * n) / d, ((im.maxX - lx) * n) / d, ((im.maxY - ly) * n) / d, ((im.minY - ly) * n) / d, n, d + 3);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.layers.set(OCCLUDER_LAYER);
  pass.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
}

/** Renders the projector's depth pass. Mounted after the golfer and sensor so it sees this frame's pose. */
export function ProjectorShadowPass({ layout }: { layout: Layout }) {
  const P = layout.projector;
  const override = useMemo(() => new THREE.MeshBasicMaterial({ colorWrite: false }), []);
  const invalidate = useThree((s) => s.invalidate);
  const last = useRef('');
  useFrame(({ gl, scene }) => {
    if (!P) return;
    aimProjector(P);
    const rt = shadowTarget();
    const prev = gl.getRenderTarget();
    const bg = scene.background;
    const ov = scene.overrideMaterial;
    scene.background = null;
    scene.overrideMaterial = override;
    gl.setRenderTarget(rt);
    gl.clear();
    gl.render(scene, pass.cam);
    gl.setRenderTarget(prev);
    scene.background = bg;
    scene.overrideMaterial = ov;
    // the golfer may pose after this pass in the same frame: draw once more so the shadow catches up
    const key = `${useSwingClock.getState().t}|${P.lens.join(',')}|${layout.ball.join(',')}`;
    if (key !== last.current) {
      last.current = key;
      invalidate();
    }
  });
  return null;
}

const VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform sampler2D depthMap;
uniform mat4 projVP;
uniform vec4 litRect;   // lit part of the screen in projector image uv: u0, v0, u1, v1
uniform vec3 bare;      // fabric under room light only
uniform vec3 lit;       // fabric gain under the projector
uniform float hasProj;
uniform float gain;     // 1 on the screen; lower on the wall / enclosure behind it (spill)
uniform float spill;    // 1: draw nothing outside the projected image (transparent)
varying vec3 vWorld;
void main() {
  vec3 col = bare;
  if (hasProj > 0.5) {
    col = bare * 0.035; // the projector room is dim: fabric outside the image is dark
    vec4 c = projVP * vec4(vWorld, 1.0);
    if (c.w > 0.0) {
      vec3 ndc = c.xyz / c.w;
      if (abs(ndc.x) <= 1.0 && abs(ndc.y) <= 1.0) {
        vec2 uv = ndc.xy * 0.5 + 0.5;
        vec3 light = bare * 0.06; // projected black
        if (uv.x >= litRect.x && uv.x <= litRect.z && uv.y >= litRect.y && uv.y <= litRect.w) {
          vec2 cuv = (uv - litRect.xy) / max(litRect.zw - litRect.xy, vec2(1e-4));
          light = max(texture2D(map, cuv).rgb * lit, bare * 0.06);
        }
        float d = texture2D(depthMap, uv).x;
        float fz = ndc.z * 0.5 + 0.5;
        float shadow = d < fz - 0.0008 ? 1.0 : 0.0;
        col = mix(light, bare * 0.035, shadow) * gain;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        return;
      }
    }
  }
  if (spill > 0.5) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function useProjectionMaterial(layout: Layout, material: ScreenMaterialId, side: THREE.Side, gain = 1) {
  const P = layout.projector;
  // auto: the software sizes the game to the screen and masks the rest of the 16:9 frame black (DL-49);
  // manual: the game fills the whole projected frame and the screen shows whatever part lands on it (DL-42)
  const masked = P?.placement === 'auto' && P.lit ? P.lit : null;
  const tex = useContentTexture(screenUrl, masked ? masked.maxX - masked.minX : 16, masked ? masked.maxY - masked.minY : 9);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      map: { value: null },
      depthMap: { value: null },
      projVP: { value: pass.vp },
      litRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      bare: { value: new THREE.Color() },
      lit: { value: new THREE.Color() },
      hasProj: { value: 0 },
      gain: { value: 1 },
      spill: { value: 0 },
    },
    side,
  }), [side]);
  useEffect(() => () => mat.dispose(), [mat]);
  const fabric = FABRIC[material];
  const u = mat.uniforms;
  u.map!.value = tex;
  u.depthMap!.value = shadowTarget().depthTexture;
  u.bare!.value.set(fabric.bare);
  u.lit!.value.set(fabric.lit);
  u.hasProj!.value = P ? 1 : 0;
  u.gain!.value = gain;
  u.spill!.value = gain < 1 ? 1 : 0;
  if (P && masked) {
    const im = P.image, w = im.maxX - im.minX, h = im.maxY - im.minY;
    u.litRect!.value.set((masked.minX - im.minX) / w, (masked.minY - im.minY) / h, (masked.maxX - im.minX) / w, (masked.maxY - im.minY) / h);
  } else {
    u.litRect!.value.set(0, 0, 1, 1);
  }
  return mat;
}

/**
 * The part of the projected picture that misses the screen, on the wall / enclosure just behind it — so a
 * picture larger than the screen visibly spills over its edges. The screen in front hides the rest.
 */
function SpillLight({ layout }: { layout: Layout }) {
  const mat = useProjectionMaterial(layout, 'gray', THREE.FrontSide, 0.3);
  const P = layout.projector;
  const scr = layout.screen;
  if (!P || !scr) return null;
  // only inside the room: the light stops at the side walls, the floor and the ceiling
  const im = P.image;
  const b = layout.room.bounds;
  const x0 = Math.max(im.minX, b.minX), x1 = Math.min(im.maxX, b.maxX);
  const y0 = Math.max(im.minY, 0), y1 = Math.min(im.maxY, layout.room.heightM);
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return null;
  return (
    <mesh material={mat} position={[(x0 + x1) / 2, (y0 + y1) / 2, scr.planeZ - 0.03]} renderOrder={-1}>
      <planeGeometry args={[x1 - x0, y1 - y0]} />
    </mesh>
  );
}

/** Impact screen (flat or curved) lit by the projector, plus the enclosure frame. */
export function ScreenRig({ layout, material, showEnclosure }: { layout: Layout; material: ScreenMaterialId; showEnclosure: boolean }) {
  const scr = layout.screen;
  const curved = !!scr?.curve;
  // The picture is projected onto the golfer's side only; from behind the screen is bare fabric.
  // The golfer sees the inside of a curved screen's cylinder, i.e. its back faces.
  const front = useProjectionMaterial(layout, material, curved ? THREE.BackSide : THREE.FrontSide);
  if (!scr) return null;
  const fabric = FABRIC[material];
  const back = <meshStandardMaterial color={fabric.bare} roughness={1} side={curved ? THREE.FrontSide : THREE.BackSide} />;
  const enc = layout.enclosure;
  return (
    <group>
      {scr.curve ? (
        <CurvedScreen scr={scr} curve={scr.curve} front={front} back={back} />
      ) : (
        <group position={scr.center}>
          {!enc && (
            <mesh position={[0, 0, -0.012]} receiveShadow>
              <boxGeometry args={[scr.widthM + 0.06, scr.heightM + 0.06, 0.02]} />
              <meshStandardMaterial color="#101415" roughness={0.8} />
            </mesh>
          )}
          <mesh material={front}>
            <planeGeometry args={[scr.widthM, scr.heightM]} />
          </mesh>
          <mesh>
            <planeGeometry args={[scr.widthM, scr.heightM]} />
            {back}
          </mesh>
        </group>
      )}
      {layout.projector && <SpillLight layout={layout} />}
      {showEnclosure && enc && <Enclosure enc={enc} />}
    </group>
  );
}

/** Circular arc through the published chord (width at projection plane) and arc length (width at curve). */
function CurvedScreen({ scr, curve, front, back }: { scr: NonNullable<Layout['screen']>; curve: NonNullable<NonNullable<Layout['screen']>['curve']>; front: THREE.Material; back: React.ReactElement }) {
  const half = curve.arcM / curve.radiusM / 2;
  const r = curve.radiusM;
  // Circle centre sits in front of the screen (towards the golfer); the deepest point is the screen plane.
  const geo = <cylinderGeometry args={[r, r, scr.heightM, 64, 1, true, Math.PI - half, 2 * half]} />;
  return (
    <group position={[0, scr.bottomM + scr.heightM / 2, scr.planeZ + r]}>
      <mesh material={front}>{geo}</mesh>
      <mesh>{geo}{back}</mesh>
    </group>
  );
}

const FRAME = '#1A1E20';
const FABRIC_BLACK = '#0B0E0F';

function Pipe({ from, to, r }: { from: Vec3; to: Vec3; r: number }) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const len = a.distanceTo(b);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return (
    <mesh position={mid} quaternion={q} castShadow>
      <cylinderGeometry args={[r, r, len, 12]} />
      <meshStandardMaterial color={FRAME} roughness={0.45} metalness={0.55} />
    </mesh>
  );
}

/**
 * Carl's Place enclosure at its actual outer dimensions: EMT frame (screen plane → front edge),
 * backset rear fittings, BlackStop side/top fabric and turf floor.
 */
function Enclosure({ enc }: { enc: NonNullable<Layout['enclosure']> }) {
  const r = enc.pipeOdM / 2;
  const x0 = enc.minX + r;
  const x1 = enc.maxX - r;
  const top = enc.topY - r;
  const zs = enc.minZ;
  const zf = enc.maxZ;
  const zb = enc.backZ;
  const w = enc.maxX - enc.minX;
  const d = zf - zs;
  const cx = 0;
  const cz = (zs + zf) / 2;
  const pipes: [Vec3, Vec3][] = [
    // uprights at the screen plane and the front edge
    [[x0, 0, zs], [x0, top, zs]], [[x1, 0, zs], [x1, top, zs]],
    [[x0, 0, zf], [x0, top, zf]], [[x1, 0, zf], [x1, top, zf]],
    // top frame
    [[x0, top, zs], [x1, top, zs]], [[x0, top, zf], [x1, top, zf]],
    [[x0, top, zs], [x0, top, zf]], [[x1, top, zs], [x1, top, zf]],
    // backset rear fittings (screen tension frame)
    [[x0, top, zs], [x0, top, zb]], [[x1, top, zs], [x1, top, zb]], [[x0, top, zb], [x1, top, zb]],
    [[x0, 0, zb], [x0, top, zb]], [[x1, 0, zb], [x1, top, zb]],
  ];
  return (
    <group>
      {pipes.map(([a, b], i) => <Pipe key={i} from={a} to={b} r={r} />)}
      {/* BlackStop side + top fabric (semi-transparent so the inside stays readable) */}
      {[enc.minX + 0.002, enc.maxX - 0.002].map((x, i) => (
        <mesh key={`n${i}`} position={[x, top / 2, cz]} rotation-y={Math.PI / 2}>
          <planeGeometry args={[d, top]} />
          <meshStandardMaterial color={FABRIC_BLACK} transparent opacity={0.6} side={THREE.DoubleSide} depthWrite={false} roughness={1} />
        </mesh>
      ))}
      <mesh position={[cx, top, cz]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={FABRIC_BLACK} transparent opacity={0.38} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* turf floor inside the enclosure */}
      <mesh position={[cx, 0.002, cz]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#1F3A26" roughness={1} />
      </mesh>
    </group>
  );
}

/** Ceiling projector at its catalog body size + drop mount + translucent light pyramid to the screen corners. */
export function ProjectorRig({ layout, showBeam }: { layout: Layout; showBeam: boolean }) {
  const P = layout.projector;
  const beam = useMemo(() => {
    if (!P) return null;
    const l = P.lens;
    const c = P.corners;
    const pos = new Float32Array([
      ...l, ...c[0], ...c[1],
      ...l, ...c[1], ...c[2],
      ...l, ...c[2], ...c[3],
      ...l, ...c[3], ...c[0],
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [P]);
  if (!P || !beam) return null;
  const [bx, by, bz] = P.body.center;
  const [w, h, d] = P.body.size;
  const ceiling = layout.room.heightM;
  const poleLen = Math.max(0, ceiling - (by + h / 2));
  const lensR = Math.min(0.045, h * 0.38);
  return (
    <group>
      <group position={[bx, by, bz]}>
        <mesh castShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#E7EAE8" roughness={0.45} metalness={0.1} />
        </mesh>
        <mesh position={[0, -h * 0.3, 0]}>
          <boxGeometry args={[w * 1.002, h * 0.4, d * 1.002]} />
          <meshStandardMaterial color="#2A2F31" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, -d / 2 - 0.012]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[lensR, lensR * 1.12, 0.03, 24]} />
          <meshStandardMaterial color="#121516" roughness={0.2} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0, -d / 2 - 0.028]}>
          <circleGeometry args={[lensR * 0.8, 24]} />
          <meshBasicMaterial color="#FFF6D8" toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        {poleLen > 0.01 && (
          <mesh position={[0, h / 2 + poleLen / 2, 0]} castShadow>
            <cylinderGeometry args={[0.018, 0.018, poleLen, 12]} />
            <meshStandardMaterial color="#1A1E20" roughness={0.5} metalness={0.6} />
          </mesh>
        )}
        <mesh position={[0, h / 2 + poleLen - 0.005, 0]}>
          <boxGeometry args={[0.16, 0.01, 0.16]} />
          <meshStandardMaterial color="#1A1E20" />
        </mesh>
      </group>
      {showBeam && (
        <group>
          <Line points={[...P.corners, P.corners[0]]} color="#FFF0B0" lineWidth={1.2} dashed dashSize={0.06} gapSize={0.04} transparent opacity={0.75} />
          <mesh geometry={beam} renderOrder={1}>
            <meshBasicMaterial color="#FFF3C4" transparent opacity={0.065} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </mesh>
          {P.corners.map((c, i) => (
            <Line key={i} points={[P.lens, c]} color="#FFF0B0" lineWidth={1} transparent opacity={0.35} />
          ))}
        </group>
      )}
    </group>
  );
}
