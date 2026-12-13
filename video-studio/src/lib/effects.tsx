import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {rand} from './motion';

/** Animated brand gradient background with slow-drifting light blobs. */
export const GradientBG: React.FC<{colors: string[]; base?: string; speed?: number}> = ({colors, base = '#07162D', speed = 1}) => {
  const frame = useCurrentFrame();
  const t = (frame / 30) * speed;
  return (
    <AbsoluteFill style={{background: base, overflow: 'hidden'}}>
      {colors.map((c, i) => {
        const x = 50 + 35 * Math.sin(t * 0.35 + i * 2.1);
        const y = 50 + 30 * Math.cos(t * 0.28 + i * 1.7);
        return (
          <div key={i} style={{position: 'absolute', left: `${x}%`, top: `${y}%`, width: '70%', aspectRatio: '1',
            transform: 'translate(-50%,-50%)', borderRadius: '50%', background: c, filter: 'blur(160px)', opacity: 0.55}} />
        );
      })}
    </AbsoluteFill>
  );
};

/** Deterministic particle field (dust / bokeh / sparks). Depth gives parallax + size + blur. */
export const Particles: React.FC<{count?: number; color?: string; speed?: number; seed?: number; burstAt?: number}> = ({
  count = 80, color = '#77E7FF', speed = 1, seed = 1, burstAt,
}) => {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      {Array.from({length: count}).map((_, i) => {
        const z = rand(seed * 100 + i); // 0 far .. 1 near
        const size = 2 + z * 7;
        let x = rand(seed * 300 + i) * width;
        let y = (rand(seed * 500 + i) * height - frame * speed * (0.4 + z * 1.6)) % height;
        if (y < 0) y += height;
        if (burstAt !== undefined && frame >= burstAt) {
          const k = (frame - burstAt) / fps;
          const ang = rand(seed * 700 + i) * Math.PI * 2;
          const v = 300 + z * 900;
          x = width / 2 + Math.cos(ang) * v * k;
          y = height / 2 + Math.sin(ang) * v * k;
        }
        const tw = 0.5 + 0.5 * Math.sin(frame * 0.15 + i);
        return (
          <div key={i} style={{position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: '50%',
            background: color, opacity: (0.25 + z * 0.6) * tw, filter: `blur(${(1 - z) * 2}px)`,
            boxShadow: `0 0 ${size * 3}px ${color}`}} />
        );
      })}
    </AbsoluteFill>
  );
};

/** Animated film grain via SVG turbulence (seed changes every frame). */
export const FilmGrain: React.FC<{opacity?: number}> = ({opacity = 0.08}) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{opacity, mixBlendMode: 'overlay', pointerEvents: 'none'}}>
      <svg width="100%" height="100%">
        <filter id={`grain-${frame}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={frame % 50} />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#grain-${frame})`} />
      </svg>
    </AbsoluteFill>
  );
};

export const Vignette: React.FC<{strength?: number}> = ({strength = 0.65}) => (
  <AbsoluteFill style={{pointerEvents: 'none',
    background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${strength}) 100%)`}} />
);

/** Diagonal light sweep across content (glints on logos/cards). */
export const LightSweep: React.FC<{start: number; duration?: number; angle?: number; color?: string}> = ({
  start, duration = 24, angle = 20, color = 'rgba(255,255,255,0.55)',
}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [start, start + duration], [-60, 160], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  if (frame < start || frame > start + duration) return null;
  return (
    <AbsoluteFill style={{pointerEvents: 'none', mixBlendMode: 'screen',
      background: `linear-gradient(${90 + angle}deg, transparent ${p - 12}%, ${color} ${p}%, transparent ${p + 12}%)`}} />
  );
};

/** Virtual camera: push-in, drift, roll and handheld shake for any layer stack. */
export const Camera: React.FC<{
  children: React.ReactNode; zoom?: [number, number]; pan?: [number, number]; roll?: number; shake?: number; range: [number, number];
}> = ({children, zoom = [1, 1.08], pan = [0, 0], roll = 0, shake = 0, range}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, range, [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const s = zoom[0] + (zoom[1] - zoom[0]) * p;
  const sx = shake * (Math.sin(frame * 1.7) + Math.sin(frame * 2.9) * 0.5);
  const sy = shake * (Math.cos(frame * 2.3) + Math.sin(frame * 1.1) * 0.5);
  return (
    <AbsoluteFill style={{transform: `translate(${pan[0] * p + sx}px, ${pan[1] * p + sy}px) scale(${s}) rotate(${roll * p}deg)`}}>
      {children}
    </AbsoluteFill>
  );
};

/** Flash frame for hard cuts / impacts. */
export const Flash: React.FC<{at: number; color?: string; length?: number}> = ({at, color = '#fff', length = 8}) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [at, at + 1, at + length], [0, 0.85, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return o > 0 ? <AbsoluteFill style={{background: color, opacity: o, pointerEvents: 'none'}} /> : null;
};

/** Expanding shockwave ring (pairs with impact / sub_boom SFX). */
export const Shockwave: React.FC<{at: number; color?: string}> = ({at, color = '#02CFF3'}) => {
  const frame = useCurrentFrame();
  const k = frame - at;
  if (k < 0 || k > 30) return null;
  const r = interpolate(k, [0, 30], [0, 1400]);
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', pointerEvents: 'none'}}>
      <div style={{width: r, height: r, borderRadius: '50%', border: `${interpolate(k, [0, 30], [24, 1])}px solid ${color}`,
        opacity: interpolate(k, [0, 30], [0.9, 0])}} />
    </AbsoluteFill>
  );
};
