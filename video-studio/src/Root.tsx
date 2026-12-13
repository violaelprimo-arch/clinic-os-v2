import React from 'react';
import {Composition, Folder} from 'remotion';
import {loadStudioFonts} from './lib/fonts';
import {Demo15s, DEMO_DURATION} from './projects/demo15s/Demo15s';
import {LibraryShowcase} from './projects/library/LibraryShowcase';

loadStudioFonts();

// Export presets: 16:9 1920x1080, 9:16 1080x1920, 1:1 1080x1080, 4K 3840x2160 (render with --scale=2 from 1080p).
const FORMATS = {
  Landscape: {width: 1920, height: 1080},
  Vertical: {width: 1080, height: 1920},
  Square: {width: 1080, height: 1080},
} as const;

export const Root: React.FC = () => (
  <>
    <Folder name="Demo15s">
      {Object.entries(FORMATS).map(([name, size]) => (
        <Composition key={name} id={`Demo15s-${name}`} component={Demo15s} durationInFrames={DEMO_DURATION} fps={30} {...size}
          defaultProps={{captions: false}} />
      ))}
      <Composition id="Demo15s-Captioned" component={Demo15s} durationInFrames={DEMO_DURATION} fps={30} width={1080} height={1920}
        defaultProps={{captions: true}} />
    </Folder>
    <Folder name="Library">
      <Composition id="LibraryShowcase" component={LibraryShowcase} durationInFrames={240} fps={30} width={1920} height={1080} />
    </Folder>
  </>
);
