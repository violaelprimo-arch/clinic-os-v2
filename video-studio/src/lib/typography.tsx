import React from 'react';
import {useCurrentFrame, useVideoConfig, interpolate} from 'remotion';
import {sp, SPRINGS} from './motion';

/**
 * ARABIC RULE: animate by WORD (or whole line), never by letter.
 * Splitting Arabic into per-letter spans breaks contextual shaping (letters stop joining).
 * Words are laid out with direction: rtl so the first word appears on the right.
 */
export const KineticWords: React.FC<{
  text: string; start: number; stagger?: number; size?: number; color?: string; font?: string; weight?: number;
  preset?: keyof typeof SPRINGS; style?: 'slam' | 'rise' | 'blur'; highlight?: Record<string, string>; times?: number[];
}> = ({text, start, stagger = 4, size = 110, color = '#fff', font = 'Cairo', weight = 900, preset = 'punch', style = 'rise', highlight = {}, times}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const words = text.split(/\s+/);
  return (
    <div dir="rtl" style={{display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `0 ${size * 0.28}px`,
      fontFamily: font, fontWeight: weight, fontSize: size, lineHeight: 1.35, color, textAlign: 'center'}}>
      {words.map((w, i) => {
        const at = times ? times[i] ?? start : start + i * stagger;
        const s = sp(frame, fps, preset, at);
        const o = interpolate(frame - at, [0, 5], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
        const tr =
          style === 'slam' ? `scale(${interpolate(s, [0, 1], [2.4, 1])})`
          : style === 'blur' ? `translateY(${(1 - s) * 30}px)`
          : `translateY(${(1 - s) * size * 0.7}px) rotate(${(1 - s) * -6}deg)`;
        const blur = style === 'blur' || style === 'slam' ? (1 - s) * 18 : 0;
        const key = w.replace(/[.،!؟,]/g, '');
        return (
          <span key={i} style={{display: 'inline-block', transform: tr, opacity: o, filter: `blur(${Math.max(0, blur)}px)`,
            color: highlight[key] ?? color, textShadow: highlight[key] ? `0 0 40px ${highlight[key]}88` : undefined}}>
            {w}
          </span>
        );
      })}
    </div>
  );
};

/** Word-highlight captions from VO word timings (seconds relative to line start). Arabic-safe. */
export const Captions: React.FC<{
  lines: {start: number; words: {w: string; start: number; end: number}[]}[];
  size?: number; font?: string; activeColor?: string; bottom?: number;
}> = ({lines, size = 46, font = 'Cairo', activeColor = '#02CFF3', bottom = 70}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps;
  const line = [...lines].reverse().find((l) => t >= l.start);
  if (!line) return null;
  const last = line.words[line.words.length - 1];
  if (!last || t > line.start + last.end + 0.6) return null;
  return (
    <div dir="rtl" style={{position: 'absolute', bottom, left: 0, right: 0, display: 'flex', justifyContent: 'center'}}>
      <div style={{background: 'rgba(4,14,32,0.62)', backdropFilter: 'blur(8px)', padding: '10px 28px', borderRadius: 18,
        fontFamily: font, fontWeight: 700, fontSize: size, color: '#fff', display: 'flex', gap: size * 0.3}}>
        {line.words.map((w, i) => {
          const on = t >= line.start + w.start;
          return <span key={i} style={{color: on ? activeColor : 'rgba(255,255,255,0.55)', transition: 'none'}}>{w.w}</span>;
        })}
      </div>
    </div>
  );
};
