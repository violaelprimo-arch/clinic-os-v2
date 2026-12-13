# SaaS — examples

```bash
node scripts/capture.mjs http://localhost:3000/dashboard captures/dash --w 1440 --h 900 --scale 2 --selector ".stats,.table"
node scripts/capture.mjs https://example.com captures/site --scroll   # + scroll .webm
ffmpeg -i captures/site/*.webm -c:v libx264 -crf 18 -pix_fmt yuv420p public/captures/site-scroll.mp4
```
## Cursor move + click
```tsx
const p = tween(frame, 20, 40, [0, 1], EASE.inOut);
const x = interpolate(p, [0, 1], [200, 860]), y = interpolate(p, [0, 1], [700, 420]) - Math.sin(p * Math.PI) * 80; // arc
const click = sp(frame, fps, 'snappy', 42);
<svg style={{position: 'absolute', left: x, top: y, transform: `scale(${1 - 0.1 * Math.sin(click * Math.PI)})`}}>…arrow…</svg>
```
Phone UI mock: Scene C in `src/projects/demo15s/Demo15s.tsx` (rows, live counter, notification, light sweep).
