import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';

// Licensed (SIL OFL 1.1) Arabic families shipped in public/fonts. Each family covers Arabic + Latin.
export const FONTS = {
  cairo: 'Cairo',
  alexandria: 'Alexandria',
  tajawal: 'Tajawal',
  plex: 'IBM Plex Sans Arabic',
  changa: 'Changa',
} as const;

const FILES: [string, string, string][] = [
  ['Cairo', 'Cairo-400.ttf', '400'], ['Cairo', 'Cairo-700.ttf', '700'], ['Cairo', 'Cairo-900.ttf', '900'],
  ['Alexandria', 'Alexandria-400.ttf', '400'], ['Alexandria', 'Alexandria-700.ttf', '700'], ['Alexandria', 'Alexandria-900.ttf', '900'],
  ['Tajawal', 'Tajawal-400.ttf', '400'], ['Tajawal', 'Tajawal-700.ttf', '700'], ['Tajawal', 'Tajawal-900.ttf', '900'],
  ['IBM Plex Sans Arabic', 'IBMPlexSansArabic-400.ttf', '400'], ['IBM Plex Sans Arabic', 'IBMPlexSansArabic-700.ttf', '700'],
  ['Changa', 'Changa-400.ttf', '400'], ['Changa', 'Changa-700.ttf', '700'], ['Changa', 'Changa-800.ttf', '800'],
];

let loaded: Promise<unknown> | null = null;
/** Call once at module scope of Root; loadFont blocks rendering until fonts are ready. */
export const loadStudioFonts = () =>
  (loaded ??= Promise.all(
    FILES.map(([family, file, weight]) => loadFont({family, url: staticFile(`fonts/${file}`), weight})),
  ));
