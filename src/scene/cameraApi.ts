/** Imperative bridge from DOM buttons (zoom ±, share) to the active R3F camera. Set by CameraRig. */
export type CameraPose = [number, number, number, number, number, number]; // position xyz, orbit target xyz

export const cameraApi: {
  zoom: (factor: number) => void;
  snapshot: (() => string) | null;
  /** the 3D camera right now (null in the 2D/orthographic views) */
  pose: (() => CameraPose | null) | null;
  /** a shared link's 3D camera, used once by the first 3D camera that mounts (DL-68) */
  initialPose: CameraPose | null;
} = { zoom: () => {}, snapshot: null, pose: null, initialPose: null };
