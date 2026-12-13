import React from 'react';
import {AbsoluteFill} from 'remotion';
import type {TransitionPresentation, TransitionPresentationComponentProps} from '@remotion/transitions';

/**
 * Custom presentations for <TransitionSeries.Transition presentation={...} timing={...}/>.
 * Built-ins worth reusing too: fade, slide, wipe, flip, clockWipe, iris from @remotion/transitions/*.
 */
type Empty = Record<string, never>;

const ZoomBlurC: React.FC<TransitionPresentationComponentProps<Empty>> = ({children, presentationDirection, presentationProgress: p}) => {
  const entering = presentationDirection === 'entering';
  const scale = entering ? 0.6 + 0.4 * p : 1 + 1.5 * p;
  const blur = entering ? (1 - p) * 30 : p * 30;
  const opacity = entering ? p : 1 - p;
  return <AbsoluteFill style={{transform: `scale(${scale})`, filter: `blur(${blur}px)`, opacity}}>{children}</AbsoluteFill>;
};
/** Punch-through zoom with radial blur feel. Pair with whoosh_short. */
export const zoomBlur = (): TransitionPresentation<Empty> => ({component: ZoomBlurC, props: {}});

const GlitchC: React.FC<TransitionPresentationComponentProps<Empty>> = ({children, presentationDirection, presentationProgress: p}) => {
  const entering = presentationDirection === 'entering';
  const k = entering ? 1 - p : p; // 0 = clean, 1 = fully glitched
  const slices = 8;
  if (k < 0.02) return <AbsoluteFill>{children}</AbsoluteFill>;
  return (
    <AbsoluteFill style={{opacity: entering ? Math.min(1, p * 2) : Math.min(1, (1 - p) * 2)}}>
      {Array.from({length: slices}).map((_, i) => {
        const off = Math.sin(i * 91.7 + k * 40) * 160 * k;
        return (
          <AbsoluteFill key={i} style={{clipPath: `inset(${(i / slices) * 100}% 0 ${100 - ((i + 1) / slices) * 100}% 0)`,
            transform: `translateX(${off}px)`, filter: i % 3 === 0 ? `hue-rotate(${k * 90}deg)` : undefined}}>
            {children}
          </AbsoluteFill>
        );
      })}
    </AbsoluteFill>
  );
};
/** RGB slice glitch. Pair with glitch SFX. */
export const glitchSlice = (): TransitionPresentation<Empty> => ({component: GlitchC, props: {}});

const LightLeakC: React.FC<TransitionPresentationComponentProps<{color: string}>> = ({children, presentationDirection, presentationProgress: p, passedProps}) => {
  const entering = presentationDirection === 'entering';
  const leak = Math.sin(p * Math.PI);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{opacity: entering ? p : 1 - p}}>{children}</AbsoluteFill>
      {entering && (
        <AbsoluteFill style={{mixBlendMode: 'screen', opacity: leak,
          background: `radial-gradient(ellipse at ${20 + 60 * p}% 40%, ${passedProps.color} 0%, transparent 60%)`}} />
      )}
    </AbsoluteFill>
  );
};
/** Warm/brand light leak cross-dissolve. Pair with shimmer. */
export const lightLeak = (color = 'rgba(119,231,255,0.9)'): TransitionPresentation<{color: string}> => ({component: LightLeakC, props: {color}});

const PushC: React.FC<TransitionPresentationComponentProps<{dir: 1 | -1}>> = ({children, presentationDirection, presentationProgress: p, passedProps}) => {
  // RTL-aware push: dir=1 (Arabic flow) brings the next scene in from the left and pushes the old one out to the right
  const x = presentationDirection === 'entering' ? -(1 - p) * 100 * passedProps.dir : p * 100 * passedProps.dir;
  const blur = Math.sin(p * Math.PI) * 14;
  return <AbsoluteFill style={{transform: `translateX(${x}%)`, filter: `blur(${blur}px)`}}>{children}</AbsoluteFill>;
};
/** Motion-blurred whip push. dir 1 = RTL story flow. Pair with swipe. */
export const whipPush = (dir: 1 | -1 = 1): TransitionPresentation<{dir: 1 | -1}> => ({component: PushC, props: {dir}});
