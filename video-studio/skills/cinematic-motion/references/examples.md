# Cinematic motion — worked snippets

## Hero push-in with 3 depth planes + motion blur only on the fast layer
```tsx
<AbsoluteFill>
  <GradientBG colors={[C.primary, C.cyan]} speed={0.6} />            {/* back: slow */}
  <Camera range={[0, 90]} zoom={[1.0, 1.08]}>                        {/* mid: camera alive */}
    <CameraMotionBlur shutterAngle={180} samples={6}>
      <Card style={{transform: `translateY(${(1 - sp(frame, fps, 'snappy', 6)) * 300}px)`}} />
    </CameraMotionBlur>
  </Camera>
  <Particles count={60} speed={2} /> <Vignette /> <FilmGrain />      {/* front: fastest */}
</AbsoluteFill>
```

## The "hit" (one frame, everything together)
```tsx
const HIT = 90;
<Flash at={HIT} /> <Shockwave at={HIT} /> <Particles burstAt={HIT} count={120} />
// scale: heavy spring from HIT; SFX: [HIT,'impact',.75],[HIT,'sub_boom',.6],[HIT+12,'shimmer',.4]
```

## Stagger that overlaps (not queued)
`items.map((it, i) => sp(frame, fps, 'snappy', 10 + i * 4))` — 4 f apart, each takes ~18 f, so 3–4 are moving at once.

## Shot vocabulary → implementation
| Shot | Implementation |
|---|---|
| push-in reveal | `Camera zoom=[1.15,1]` + blur 12→0 on subject |
| whip pan | `whipPush` transition 10 f + swipe SFX |
| parallax slide | 3 layers translateX at speeds 0.3/0.6/1.0 |
| rack focus | blur bg 0→10 px while fg 10→0 over 12 f |
| dolly zoom feel | subject scale ↑ while bg scale ↓ |
| handheld | `Camera shake={3}` (≤ 4 px) |
