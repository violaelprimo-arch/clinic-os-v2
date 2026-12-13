import React from 'react';
import {AbsoluteFill, Audio, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {TransitionSeries, linearTiming} from '@remotion/transitions';
import {CameraMotionBlur} from '@remotion/motion-blur';
import {GradientBG, Particles, FilmGrain, Vignette, LightSweep, Camera, Flash, Shockwave} from '../../lib/effects';
import {KineticWords, Captions} from '../../lib/typography';
import {zoomBlur, glitchSlice, whipPush} from '../../lib/transitions';
import {Icon} from '../../lib/icons';
import {HeroCross} from '../../lib/three/HeroCross';
import {sp, tween, beatPulse, f} from '../../lib/motion';
import timing from '../../../public/demo-15s/vo/timing.json';
import beatsJson from '../../../public/sfx/music_bed_120.beats.json';

// Brand: Yalla Clinic (from the app's globals.css)
const C = {navy: '#07162D', deep: '#061A38', primary: '#087CF4', cyan: '#02CFF3', sky: '#77E7FF', ice: '#F4FAFF'};
const FPS = 30;
const toArabicDigits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
// Absolute timeline (frames). Scene cuts sit on music beats (every 15f at 120 BPM).
const VO_AT = {s1: 6, s2a: 120, s2b: 150, s2c: 180, s3: 240, s4: 330}; // s2a-c land exactly on beats
const T = 12; // transition length
const SCENES = {a: 126, b: 126, c: 108, d: 126}; // sum - 3*T = 450 = 15 s
const BEATS = beatsJson.beats;
type Line = {duration: number; words: {w: string; start: number; end: number}[]};
const VO = timing as unknown as Record<keyof typeof VO_AT, Line>;
const wordsAt = (id: keyof typeof VO_AT, sceneStart: number) => VO[id].words.map((w) => VO_AT[id] - sceneStart + f(w.start, FPS));

const useLayout = () => {
  const {width, height} = useVideoConfig();
  const portrait = height > width * 1.2;
  const square = !portrait && width < height * 1.2;
  const k = Math.min(width, height) / 1080; // typography scales with the short side
  return {portrait, square, k, width, height};
};

/* ── Scene A: problem hook — 3D hero + kinetic question ─────────────────── */
const SceneA: React.FC = () => {
  const frame = useCurrentFrame();
  const {k, portrait, square} = useLayout();
  const words = wordsAt('s1', 0);
  const hero = portrait ? 'translateY(-17%) scale(0.42)' : square ? 'translateY(-17%) scale(0.52)' : 'translateY(-7%) scale(0.56)';
  return (
    <AbsoluteFill>
      <GradientBG colors={[C.primary, '#3a1c71', C.cyan]} base={C.navy} />
      <Particles count={70} color={C.sky} speed={1.2} seed={3} />
      <Camera range={[0, 126]} zoom={[1.12, 1]} roll={-1.5}>
        <AbsoluteFill style={{opacity: 0.85, transform: hero}}>
          <HeroCross color={C.primary} ring={C.cyan} enterAt={2} />
        </AbsoluteFill>
        <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: (portrait ? 520 : square ? 110 : 90) * k, paddingInline: 60 * k}}>
          <KineticWords text={VO.s1.words.map((w) => w.w).join(' ')} start={0} times={words} size={100 * k} style="rise"
            highlight={{'الورق': C.cyan, 'العيادة': C.cyan}} />
        </AbsoluteFill>
      </Camera>
    </AbsoluteFill>
  );
};

/* ── Scene B: three slams on the VO words (مواعيد / روشتات / حسابات) ─────── */
const SceneB: React.FC = () => {
  const frame = useCurrentFrame();
  const {k: k0, portrait, square} = useLayout();
  const k = square ? k0 * 0.62 : k0;
  const start = SCENES.a - T;
  const times = [VO_AT.s2a, VO_AT.s2b, VO_AT.s2c].map((t) => t - start);
  const items = [
    {w: 'مواعيد', icon: 'calendar' as const}, {w: 'روشتات', icon: 'prescription' as const}, {w: 'حسابات', icon: 'wallet' as const},
  ];
  const pulse = beatPulse(frame + start, FPS, BEATS);
  return (
    <AbsoluteFill>
      <GradientBG colors={[C.primary, C.cyan, '#1b2a6b']} base={C.deep} speed={1.6} />
      <Particles count={50} color="#fff" speed={2.5} seed={9} />
      <AbsoluteFill dir="rtl" style={{flexDirection: portrait ? 'column' : 'row', justifyContent: 'center', alignItems: 'center', gap: 70 * k}}>
        {items.map((it, i) => {
          const s = sp(frame, FPS, 'punch', times[i]);
          const on = frame >= times[i];
          const active = on && (i === items.length - 1 || frame < times[i + 1]);
          return (
            <div key={i} style={{opacity: on ? 1 : 0, transform: `scale(${interpolate(s, [0, 1], [2.2, active ? 1.08 + pulse * 0.04 : 0.92])})`,
              filter: `blur(${(1 - s) * 14}px)`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 * k,
              padding: `${38 * k}px ${46 * k}px`, borderRadius: 36 * k, minWidth: 360 * k,
              background: active ? 'linear-gradient(160deg, rgba(8,124,244,0.55), rgba(2,207,243,0.25))' : 'rgba(255,255,255,0.06)',
              border: `2px solid ${active ? C.cyan : 'rgba(255,255,255,0.15)'}`,
              boxShadow: active ? `0 0 ${60 + pulse * 40}px rgba(2,207,243,0.45)` : 'none'}}>
              <Icon name={it.icon} size={120 * k} color={active ? '#fff' : C.sky} draw={tween(frame, times[i], times[i] + 14)} />
              <div style={{fontFamily: 'Alexandria', fontWeight: 900, fontSize: 84 * k, color: '#fff'}}>{it.w}</div>
            </div>
          );
        })}
      </AbsoluteFill>
      {times.map((t, i) => <Flash key={i} at={t} color={C.sky} length={6} />)}
    </AbsoluteFill>
  );
};

/* ── Scene C: product UI with camera move + motion blur ─────────────────── */
const Row: React.FC<{at: number; name: string; time: string; status: string; color: string; k: number}> = ({at, name, time, status, color, k}) => {
  const frame = useCurrentFrame();
  const s = sp(frame, FPS, 'snappy', at);
  return (
    <div dir="rtl" style={{display: 'flex', alignItems: 'center', gap: 22 * k, padding: `${20 * k}px ${26 * k}px`, borderRadius: 22 * k,
      background: '#fff', boxShadow: '0 10px 30px rgba(6,26,56,0.12)', opacity: s, transform: `translateX(${(1 - s) * -80 * k}px)`}}>
      <div style={{width: 64 * k, height: 64 * k, borderRadius: '50%', background: `${color}22`, display: 'grid', placeItems: 'center'}}>
        <Icon name="users" size={36 * k} color={color} />
      </div>
      <div style={{flex: 1}}>
        <div style={{fontFamily: 'Cairo', fontWeight: 700, fontSize: 34 * k, color: '#092145'}}>{name}</div>
        <div style={{fontFamily: 'IBM Plex Sans Arabic', fontSize: 26 * k, color: '#7387A3'}}>{time}</div>
      </div>
      <div style={{fontFamily: 'Cairo', fontWeight: 700, fontSize: 26 * k, color, background: `${color}18`, padding: `${6 * k}px ${18 * k}px`, borderRadius: 999}}>{status}</div>
    </div>
  );
};

const SceneC: React.FC = () => {
  const frame = useCurrentFrame();
  const {k, portrait, square} = useLayout();
  const start = SCENES.a + SCENES.b - 2 * T;
  const words = wordsAt('s3', start);
  const notifAt = 52;
  const ns = sp(frame, FPS, 'bouncy', notifAt);
  return (
    <AbsoluteFill>
      <GradientBG colors={[C.sky, C.primary, '#ffffff']} base={C.ice} speed={0.8} />
      <CameraMotionBlur shutterAngle={180} samples={6}>
        <Camera range={[0, 108]} zoom={[0.9, 1.06]} pan={[portrait ? 0 : -40, -20]} roll={1}>
          <AbsoluteFill style={{flexDirection: portrait ? 'column' : 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 70 * k, padding: 60 * k}}>
            <div dir="rtl" style={{textAlign: portrait ? 'center' : 'right', maxWidth: (portrait ? 900 : square ? 380 : 640) * k}}>
              <KineticWords text={VO.s3.words.map((w) => w.w).join(' ')} start={0} times={words} size={(square ? 64 : 80) * k} color="#092145" style="blur"
                highlight={{'واحد': C.primary, 'موبايلك': C.primary}} />
            </div>
            <div style={{position: 'relative', flexShrink: 0, width: 520 * k, height: 860 * k, zoom: square ? 0.78 : 1, borderRadius: 64 * k, background: '#0b1b33', padding: 16 * k,
              boxShadow: '0 50px 120px rgba(6,26,56,0.35)', transform: `perspective(1600px) rotateY(${tween(frame, 0, 60, [-18, -6])}deg) rotateX(${tween(frame, 0, 60, [10, 3])}deg)`}}>
              <div style={{width: '100%', height: '100%', borderRadius: 50 * k, background: C.ice, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 18 * k, padding: 24 * k}}>
                <div dir="rtl" style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                  <div style={{fontFamily: 'Alexandria', fontWeight: 900, fontSize: 38 * k, color: '#092145'}}>مواعيد النهارده</div>
                  <Icon name="bell" size={40 * k} color={C.primary} />
                </div>
                <div style={{borderRadius: 26 * k, padding: 24 * k, color: '#fff', background: `linear-gradient(135deg, ${C.primary}, ${C.cyan})`}}>
                  <div dir="rtl" style={{fontFamily: 'Cairo', fontSize: 26 * k, opacity: 0.85}}>الدور الحالي</div>
                  <div style={{fontFamily: 'Changa', fontWeight: 800, fontSize: 96 * k, lineHeight: 1}}>{toArabicDigits(Math.round(tween(frame, 8, 40, [11, 14])))}</div>
                </div>
                <Row at={12} k={k} name="أحمد محمود" time="١٠:٣٠ ص" status="وصل" color="#12b76a" />
                <Row at={20} k={k} name="منى سعيد" time="١١:٠٠ ص" status="انتظار" color={C.primary} />
                <Row at={28} k={k} name="كريم علي" time="١١:٣٠ ص" status="مؤكد" color="#7a5af8" />
              </div>
              <LightSweep start={36} duration={22} />
              <div dir="rtl" style={{position: 'absolute', top: -70 * k, left: -50 * k, right: -50 * k, opacity: ns, transform: `translateY(${(1 - ns) * -60}px) scale(${0.8 + ns * 0.2})`,
                background: 'rgba(255,255,255,0.96)', borderRadius: 24 * k, padding: `${18 * k}px ${24 * k}px`, display: 'flex', alignItems: 'center', gap: 16 * k,
                boxShadow: '0 20px 50px rgba(6,26,56,0.25)', fontFamily: 'Cairo', fontWeight: 700, fontSize: 28 * k, color: '#092145'}}>
                <Icon name="check" size={40 * k} color="#12b76a" draw={tween(frame, notifAt + 4, notifAt + 16)} /> تم حجز موعد جديد
              </div>
            </div>
          </AbsoluteFill>
        </Camera>
      </CameraMotionBlur>
    </AbsoluteFill>
  );
};

/* ── Scene D: logo reveal + CTA ─────────────────────────────────────────── */
const SceneD: React.FC = () => {
  const frame = useCurrentFrame();
  const {k} = useLayout();
  const start = SCENES.a + SCENES.b + SCENES.c - 3 * T;
  const hit = VO_AT.s4 - start; // impact frame (local)
  const words = wordsAt('s4', start);
  const s = sp(frame, FPS, 'heavy', hit);
  const pulse = beatPulse(frame + start, FPS, BEATS, 5);
  const cta = sp(frame, FPS, 'punch', words[2]);
  return (
    <AbsoluteFill>
      <GradientBG colors={[C.primary, C.cyan, '#2a1b6b']} base={C.navy} speed={0.6} />
      <Particles count={120} color={C.sky} seed={21} burstAt={hit} />
      <Shockwave at={hit} color={C.cyan} />
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 50 * k}}>
        <div style={{position: 'relative', transform: `scale(${interpolate(s, [0, 1], [0.4, 1]) * (1 + pulse * 0.025)})`, opacity: Math.min(1, s * 1.5),
          filter: `blur(${(1 - s) * 20}px) drop-shadow(0 0 ${40 + pulse * 30}px rgba(2,207,243,0.55))`}}>
          <Img src={staticFile('brand/logo-dark-bg.png')} style={{width: 900 * k}} />
          <LightSweep start={hit + 18} duration={26} />
        </div>
        <div dir="rtl" style={{opacity: cta, transform: `translateY(${(1 - cta) * 40}px) scale(${0.9 + cta * 0.1 + pulse * 0.03})`,
          fontFamily: 'Alexandria', fontWeight: 900, fontSize: 64 * k, color: '#fff', padding: `${20 * k}px ${64 * k}px`, borderRadius: 999,
          background: `linear-gradient(90deg, ${C.primary}, ${C.cyan})`, boxShadow: `0 0 ${50 + pulse * 40}px rgba(2,207,243,0.6)`}}>
          ابدأ النهارده
        </div>
      </AbsoluteFill>
      <Flash at={hit} color="#fff" length={10} />
    </AbsoluteFill>
  );
};

/* ── Audio: VO + ducked music + SFX spotting ────────────────────────────── */
const SFX: [number, string, number][] = [
  [0, 'reverse_riser', 0.35], [4, 'sub_boom', 0.5],
  [SCENES.a - T, 'whoosh_short', 0.6],
  [VO_AT.s2a, 'impact', 0.42], [VO_AT.s2b, 'impact', 0.42], [VO_AT.s2c, 'impact', 0.5],
  [SCENES.a + SCENES.b - 2 * T, 'glitch', 0.4],
  [240 + 12, 'pop', 0.4], [240 + 20, 'pop', 0.35], [240 + 28, 'pop', 0.35], [228 + 52, 'ding', 0.45],
  [270, 'riser', 0.45], [SCENES.a + SCENES.b + SCENES.c - 3 * T, 'swipe', 0.5],
  [VO_AT.s4, 'impact', 0.75], [VO_AT.s4, 'sub_boom', 0.7], [VO_AT.s4 + 14, 'shimmer', 0.4],
  [VO_AT.s4 + f(VO.s4.words[2].start, FPS), 'click', 0.5],
];

const voActive = (frame: number) =>
  (Object.keys(VO_AT) as (keyof typeof VO_AT)[]).some((id) => frame >= VO_AT[id] - 4 && frame <= VO_AT[id] + f(VO[id].duration, FPS) + 4);

const Soundtrack: React.FC = () => (
  <>
    <Audio src={staticFile('sfx/music_bed_120.wav')} volume={(fr) => {
      const duck = voActive(fr) ? 0.2 : 0.42;
      return duck * interpolate(fr, [0, 8, 420, 449], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    }} />
    {(Object.keys(VO_AT) as (keyof typeof VO_AT)[]).map((id) => (
      <Sequence key={id} from={VO_AT[id]}><Audio src={staticFile(`demo-15s/vo/${id}.wav`)} volume={1} /></Sequence>
    ))}
    {SFX.map(([at, name, vol], i) => (
      <Sequence key={i} from={at}><Audio src={staticFile(`sfx/${name}.wav`)} volume={vol} /></Sequence>
    ))}
  </>
);

export const Demo15s: React.FC<{captions?: boolean}> = ({captions = false}) => {
  const {k, portrait} = useLayout();
  return (
    <AbsoluteFill style={{background: C.navy}}>
      <TransitionSeries>
        <TransitionSeries.Sequence durationInFrames={SCENES.a}><SceneA /></TransitionSeries.Sequence>
        <TransitionSeries.Transition presentation={zoomBlur()} timing={linearTiming({durationInFrames: T})} />
        <TransitionSeries.Sequence durationInFrames={SCENES.b}><SceneB /></TransitionSeries.Sequence>
        <TransitionSeries.Transition presentation={glitchSlice()} timing={linearTiming({durationInFrames: T})} />
        <TransitionSeries.Sequence durationInFrames={SCENES.c}><SceneC /></TransitionSeries.Sequence>
        <TransitionSeries.Transition presentation={whipPush(1)} timing={linearTiming({durationInFrames: T})} />
        <TransitionSeries.Sequence durationInFrames={SCENES.d}><SceneD /></TransitionSeries.Sequence>
      </TransitionSeries>
      {captions && (
        <Captions size={40 * k} bottom={(portrait ? 220 : 50) * k}
          lines={(Object.keys(VO_AT) as (keyof typeof VO_AT)[]).map((id) => ({start: VO_AT[id] / FPS, words: VO[id].words}))} />
      )}
      <Vignette strength={0.5} />
      <FilmGrain opacity={0.06} />
      <Soundtrack />
    </AbsoluteFill>
  );
};

export const DEMO_DURATION = SCENES.a + SCENES.b + SCENES.c + SCENES.d - 3 * T;
