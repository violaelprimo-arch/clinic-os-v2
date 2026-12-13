# Logo animation — snippets

## Mask wipe (Arabic: reveal right → left)
```tsx
const p = tween(frame, 10, 32, [0, 100], EASE.inOut);
<div style={{clipPath: `inset(0 0 0 ${100 - p}%)`}}><Img src={staticFile('brand/logo.png')} /></div>
```
Latin wordmark: `inset(0 ${100 - p}% 0 0)` (left → right).

## Assemble from parts (SVG groups)
```tsx
const parts = [{id: 'symbol', from: [0, -200]}, {id: 'word', from: [300, 0]}, {id: 'tag', from: [0, 120]}];
parts.map((p, i) => { const s = sp(frame, fps, 'snappy', 8 + i * 4);
  return <g key={p.id} transform={`translate(${p.from[0] * (1 - s)} ${p.from[1] * (1 - s)})`} opacity={s}>{/* paths */}</g>; });
```

## Stroke draw then fill
Paths with `pathLength={1}`, `strokeDashoffset={1 - draw}` (draw 0→1 over 30 f), then `fillOpacity` 0→1 over 10 f.

## 3D sting (Blender → Remotion)
`blender -b -P ../3d-motion-graphics/scripts/blender_logo.py -- --svg logo.svg --out public/blender/logo_ --frames 60`
```tsx
<Img src={staticFile(`blender/logo_${String(Math.min(frame + 1, 60)).padStart(4, '0')}.png`)} />
```
Full worked example: SceneD in `src/projects/demo15s/Demo15s.tsx`.
