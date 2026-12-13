# Sound design — examples

## Spotting list (from the 15 s demo)
```ts
const SFX: [number, string, number][] = [
  [0, 'reverse_riser', 0.35], [4, 'sub_boom', 0.5],          // open
  [114, 'whoosh_short', 0.6],                                  // zoomBlur cut
  [120, 'impact', 0.42], [150, 'impact', 0.42], [180, 'impact', 0.5], // word slams on beats
  [228, 'glitch', 0.4], [252, 'pop', 0.4], [280, 'ding', 0.45],
  [270, 'riser', 0.45],                                        // 2 s riser ends on 330
  [330, 'impact', 0.75], [330, 'sub_boom', 0.7], [344, 'shimmer', 0.4]]; // logo hit
SFX.map(([at, n, v], i) => <Sequence key={i} from={at}><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>);
```

## Ducked music
```tsx
<Audio src={staticFile('sfx/music_bed_120.wav')} volume={(fr) => (voActive(fr) ? 0.2 : 0.42) *
  interpolate(fr, [0, 8, 420, 449], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})} />
```

## ffmpeg-only ducking
`ffmpeg -i music.wav -i vo.wav -filter_complex "[0][1]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=300[m];[m][1]amix=2:normalize=0" mix.wav`
