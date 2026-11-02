import { Line } from '@react-three/drei';
import type { Vec3 } from '../domain/layout';
import type { DomainCheck } from '../domain/rules';
import type { Aabb } from '../domain/swing';

export const ISSUE_COLOR = { FAIL: '#FF4D4F', CAUTION: '#FFB020', NOT_VERIFIED: '#8FB7FF' } as const;
export type IssueStatus = keyof typeof ISSUE_COLOR;

/** Checks that are shown in the 3D view: not met / caution / not verified, with a place to point at. */
export function visibleIssues(checks: DomainCheck[]): (DomainCheck & { status: IssueStatus })[] {
  return checks.filter((c): c is DomainCheck & { status: IssueStatus } =>
    (c.status === 'FAIL' || c.status === 'CAUTION' || c.status === 'NOT_VERIFIED') && (!!c.at || !!c.boxes?.length));
}

/** Where an issue's label goes: its point, or the top centre of its first box. */
export function issueAnchor(c: DomainCheck): Vec3 {
  if (c.at) return c.at;
  const b = c.boxes![0]!;
  return [(b.min[0] + b.max[0]) / 2, b.max[1], (b.min[2] + b.max[2]) / 2];
}

function boxEdges(b: Aabb, pad = 0.015): Vec3[][] {
  const [x0, y0, z0] = [b.min[0] - pad, b.min[1] - pad, b.min[2] - pad];
  const [x1, y1, z1] = [b.max[0] + pad, b.max[1] + pad, b.max[2] + pad];
  const c: Vec3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return e.map(([a, z]) => [c[a!]!, c[z!]!]);
}

/** Red / amber outlines around the objects involved and a pulsing marker at the problem point. */
export function IssueMarkers({ checks }: { checks: DomainCheck[] }) {
  const issues = visibleIssues(checks);
  return (
    <group>
      {issues.map((c) => (
        <group key={c.id}>
          {c.boxes?.map((b, i) => (
            <group key={i}>
              {boxEdges(b).map((seg, k) => (
                <Line key={k} points={seg} color={ISSUE_COLOR[c.status]} lineWidth={c.status === 'FAIL' ? 2.4 : 1.6} depthTest={false} renderOrder={8} transparent opacity={0.95} />
              ))}
            </group>
          ))}
          {c.at && <Pulse at={c.at} color={ISSUE_COLOR[c.status]} />}
        </group>
      ))}
    </group>
  );
}

/** Static marker (the HTML label pulses — CSS — so the canvas does not have to render continuously). */
function Pulse({ at, color }: { at: Vec3; color: string }) {
  return (
    <group position={at}>
      <mesh renderOrder={9}>
        <sphereGeometry args={[0.035, 16, 12]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} toneMapped={false} />
      </mesh>
      <mesh renderOrder={9}>
        <sphereGeometry args={[0.075, 20, 14]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.28} toneMapped={false} />
      </mesh>
    </group>
  );
}
