import {Config} from '@remotion/cli/config';
// H.264 + AAC MP4 by default, high quality for social; override per render with CLI flags.
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
Config.setCodec('h264');
Config.setCrf(16);
Config.setPixelFormat('yuv420p');
Config.setAudioCodec('aac');
Config.setAudioBitrate('320k');
Config.setChromiumOpenGlRenderer('angle'); // WebGL for Three.js; use 'swangle' on machines without GPU
Config.setConcurrency(null);
Config.setOverwriteOutput(true);
