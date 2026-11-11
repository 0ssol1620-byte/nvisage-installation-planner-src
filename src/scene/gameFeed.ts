import * as THREE from 'three';
import { T_IMPACT } from '../domain/swing';
import { SWING_SECONDS, useSwingClock } from '../store/swingClock';
import { BALL_FLIGHT_T } from './SwingAndBall';
import stillUrl from '../assets/screens/murlie-birdview.jpg';
import clipUrl from '../assets/screens/murlie-birdview.mp4';

/**
 * What the projector shows (DL-53): the MURLIE bird-view range. A still (the "Ready" screen) until the clip
 * can play; Play Swing runs the recorded shot so the ball leaves the tee on the screen when the 3D ball reaches
 * it. Scrubbing the swing seeks the clip; after the swing ends the clip runs on to the result and holds there.
 * One shared video for every projected surface (screen + spill on the wall behind it).
 */
export const FEED_ASPECT = 16 / 9;
/** In the clip, the shot registers at 2.37 s. */
const CLIP_LAUNCH_S = 2.37;
const CLIP_OFFSET_S = (T_IMPACT + BALL_FLIGHT_T) * SWING_SECONDS - CLIP_LAUNCH_S;
const clipTime = (t: number) => Math.max(0, t * SWING_SECONDS - CLIP_OFFSET_S);

type Feed = { still: THREE.Texture; live: THREE.VideoTexture; video: HTMLVideoElement; redraw: Set<() => void> };
let feed: Feed | null = null;

export function gameFeed(): Feed {
  if (feed) return feed;
  const redraw = new Set<() => void>();
  const kick = () => redraw.forEach((f) => f());
  const still = new THREE.TextureLoader().load(stillUrl, kick);
  still.colorSpace = THREE.SRGBColorSpace;
  const video = document.createElement('video');
  video.src = clipUrl;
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
  feed = { still, live, video, redraw };
  return feed;
}

/** The clip once it has a frame to show, the still before that. */
export function feedTexture(f: Feed): THREE.Texture {
  return f.video.readyState >= 2 ? f.live : f.still;
}
