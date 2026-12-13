import {Easing, interpolate, spring, SpringConfig} from 'remotion';

/** Named spring presets: pick by feel, never hand-tune per shot. */
export const SPRINGS: Record<string, Partial<SpringConfig>> = {
  punch: {damping: 12, stiffness: 220, mass: 0.6}, // slams, kinetic type
  snappy: {damping: 20, stiffness: 300}, // UI pops, no overshoot
  soft: {damping: 200}, // fades/drifts, zero bounce
  bouncy: {damping: 8, stiffness: 140}, // playful icons
  heavy: {damping: 18, stiffness: 90, mass: 1.6}, // logos, 3D objects
};

export const EASE = {
  out: Easing.bezier(0.16, 1, 0.3, 1), // expo-out: cinematic default
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  in: Easing.bezier(0.7, 0, 0.84, 0),
  anticipate: Easing.bezier(0.36, 0, 0.66, -0.56),
};

export const sp = (frame: number, fps: number, preset: keyof typeof SPRINGS = 'punch', delay = 0, durationInFrames?: number) =>
  spring({frame: frame - delay, fps, config: SPRINGS[preset], durationInFrames});

/** Clamped interpolate with an easing — the 90% case. */
export const tween = (frame: number, from: number, to: number, out: [number, number] = [0, 1], easing = EASE.out) =>
  interpolate(frame, [from, to], out, {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing});

/** Convert seconds (from VO timing / beat json) to frames. */
export const f = (sec: number, fps: number) => Math.round(sec * fps);

/** Pulse that peaks on each beat and decays: drive scale/glow for beat sync. */
export const beatPulse = (frame: number, fps: number, beats: number[], decay = 6) => {
  const t = frame / fps;
  let best = 0;
  for (const b of beats) {
    if (b > t) break;
    best = Math.max(best, Math.exp(-(t - b) * decay));
  }
  return best;
};

/** Deterministic pseudo-random in [0,1) (never Math.random in renders). */
export const rand = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
