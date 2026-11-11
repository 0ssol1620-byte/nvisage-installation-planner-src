import * as THREE from 'three';
import { T_IMPACT } from '../domain/swing';
import { SWING_SECONDS, useSwingClock } from '../store/swingClock';
import { BALL_FLIGHT_T } from './SwingAndBall';
import still43Url from '../assets/screens/murlie-range-4x3.jpg';
import clip43Url from '../assets/screens/murlie-range-4x3.mp4';
import still169Url from '../assets/screens/murlie-range-16x9.jpg';
import clip169Url from '../assets/screens/murlie-range-16x9.mp4';

/**
 * What the projector shows (DL-53, DL-54): the MURLIE range recorded at 4:3 and at 16:9 (the software lays its
 * view and HUD out for the output ratio). The clip nearest the lit area's ratio is used and fills it. A still
 * (the "Ready" screen) shows until the clip can play; Play Swing runs the recorded shot so the ball leaves the
 * tee on the screen when the 3D ball reaches it. Scrubbing the swing seeks the clip; after the swing ends the
 * clip runs on to the result and holds there. One video per ratio, shared by every projected surface.
 */
const SOURCES = {
  '4:3': { aspect: 4 / 3, still: still43Url, clip: clip43Url },
  '16:9': { aspect: 16 / 9, still: still169Url, clip: clip169Url },
} as const;
type FeedId = keyof typeof SOURCES;

/** Both clips are trimmed so the shot registers 2.37 s in. */
const CLIP_LAUNCH_S = 2.37;
const CLIP_OFFSET_S = (T_IMPACT + BALL_FLIGHT_T) * SWING_SECONDS - CLIP_LAUNCH_S;
const clipTime = (t: number) => Math.max(0, t * SWING_SECONDS - CLIP_OFFSET_S);

export type Feed = { aspect: number; still: THREE.Texture; live: THREE.VideoTexture; video: HTMLVideoElement; redraw: Set<() => void> };
const feeds = new Map<FeedId, Feed>();

/** The recording whose ratio is closest to the lit area's (width / height). */
export function feedFor(aspect: number): Feed {
  const id = (Object.keys(SOURCES) as FeedId[]).reduce((a, b) =>
    Math.abs(Math.log(aspect / SOURCES[b].aspect)) < Math.abs(Math.log(aspect / SOURCES[a].aspect)) ? b : a);
  return gameFeed(id);
}

function gameFeed(id: FeedId): Feed {
  const existing = feeds.get(id);
  if (existing) return existing;
  const src = SOURCES[id];
  const redraw = new Set<() => void>();
  const kick = () => redraw.forEach((f) => f());
  const still = new THREE.TextureLoader().load(src.still, kick);
  still.colorSpace = THREE.SRGBColorSpace;
  const video = document.createElement('video');
  video.src = src.clip;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const live = new THREE.VideoTexture(video);
  live.colorSpace = THREE.SRGBColorSpace;
  // the canvas renders on demand: ask for a frame for every new video frame while the clip plays
  const pump = () => {
    kick();
    if (video.paused || video.ended) return;
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(pump);
    else requestAnimationFrame(pump);
  };
  video.addEventListener('playing', pump);
  video.addEventListener('loadeddata', kick);
  video.addEventListener('seeked', kick);
  // start where the swing clock stands (a feed created mid-swing, e.g. after a screen change)
  video.currentTime = clipTime(useSwingClock.getState().t);
  useSwingClock.subscribe((s, prev) => {
    if (s.playing && (!prev.playing || s.shot !== prev.shot)) {
      video.currentTime = clipTime(s.t);
      void video.play().catch(() => {});
    } else if (!s.playing && prev.playing && s.t >= 1) {
      // the swing has finished; the shot on the screen carries on
    } else if (!s.playing && (prev.playing || s.t !== prev.t)) {
      video.pause();
      video.currentTime = clipTime(s.t);
    }
  });
  const feed: Feed = { aspect: src.aspect, still, live, video, redraw };
  feeds.set(id, feed);
  return feed;
}

/** The clip once it has a frame to show, the still before that. */
export function feedTexture(f: Feed): THREE.Texture {
  return f.video.readyState >= 2 ? f.live : f.still;
}
