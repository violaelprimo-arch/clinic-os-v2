# Beat sync — examples

Tested on the generated beds: 120 BPM → `bpm≈119.99`, beats `[0.0, 0.5, 1.0…]`; 128 BPM → `bpm≈127.99`, step 0.4688 s (with `--grid`).

## Beat-placed words (strongest sync trick)
Split a list into one VO line per word, then `VO_AT = {s2a: 120, s2b: 150, s2c: 180}` (= beats 8, 10, 12 at 120 BPM/30 fps).

## Pulse on the beat
```tsx
const pulse = beatPulse(frame + sceneStart, fps, beats.beats, 6); // 1 → 0 after each beat
style={{transform: `scale(${1 + pulse * 0.04})`, boxShadow: `0 0 ${40 + pulse * 40}px #02CFF3`}}
```
`sceneStart` converts the scene-local frame (inside TransitionSeries) back to absolute time.
