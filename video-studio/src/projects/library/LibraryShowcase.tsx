import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {TransitionSeries, linearTiming} from '@remotion/transitions';
import {GradientBG, Particles, FilmGrain, Vignette} from '../../lib/effects';
import {KineticWords} from '../../lib/typography';
import {Icon, ICONS} from '../../lib/icons';
import {zoomBlur, glitchSlice, lightLeak} from '../../lib/transitions';
import {FONTS} from '../../lib/fonts';
import {tween} from '../../lib/motion';

/** Visual catalog of the reusable library: fonts, kinetic type, icons, transitions. Render a still to browse. */
const Fonts: React.FC = () => (
  <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', gap: 18}}>
    <GradientBG colors={['#087CF4', '#02CFF3']} />
    {Object.values(FONTS).map((fam, i) => (
      <div key={fam} dir="rtl" style={{display: 'flex', gap: 40, alignItems: 'baseline', zIndex: 1}}>
        <KineticWords text="استوديو موشن عربي احترافي ١٢٣" start={i * 6} font={fam} size={64} weight={700} />
        <span style={{fontFamily: 'sans-serif', color: '#77E7FF', fontSize: 26, direction: 'ltr'}}>{fam}</span>
      </div>
    ))}
  </AbsoluteFill>
);

const Icons: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: '#07162D', display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', placeItems: 'center', padding: 120}}>
      {ICONS.map((n, i) => (
        <div key={n} style={{textAlign: 'center', color: '#7387A3', fontFamily: 'sans-serif', fontSize: 22}}>
          <Icon name={n} size={110} draw={tween(frame, i * 3, i * 3 + 20)} />
          <div>{n}</div>
        </div>
      ))}
      <Particles count={40} />
    </AbsoluteFill>
  );
};

const Styles: React.FC = () => (
  <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', gap: 60}}>
    <GradientBG colors={['#7a5af8', '#087CF4', '#02CFF3']} base="#061A38" />
    <KineticWords text="حركة كلمة بكلمة" start={4} style="slam" size={110} />
    <KineticWords text="ظهور بالضبابية" start={20} style="blur" size={90} />
    <KineticWords text="صعود سينمائي ناعم" start={36} style="rise" size={90} highlight={{'سينمائي': '#02CFF3'}} />
  </AbsoluteFill>
);

export const LibraryShowcase: React.FC = () => (
  <AbsoluteFill>
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={90}><Fonts /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={lightLeak()} timing={linearTiming({durationInFrames: 15})} />
      <TransitionSeries.Sequence durationInFrames={90}><Icons /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={glitchSlice()} timing={linearTiming({durationInFrames: 12})} />
      <TransitionSeries.Sequence durationInFrames={87}><Styles /></TransitionSeries.Sequence>
    </TransitionSeries>
    <Vignette /><FilmGrain />
  </AbsoluteFill>
);
