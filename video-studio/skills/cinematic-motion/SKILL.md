---
name: cinematic-motion
description: Cinematic 2D motion graphics in Remotion with the studio library - camera moves, spring/easing vocabulary, depth layering, particles, motion blur, light sweeps, flashes, shockwaves, kinetic layouts and transitions. Use when building or polishing the animation of any scene, موشن جرافيك سينمائي, to make motion feel premium instead of templated.
---

# Cinematic motion

## Library first (`src/lib/`) — compose, don't rewrite
| Need | Use |
|---|---|
| timing feel | `SPRINGS` punch/snappy/soft/bouncy/heavy, `EASE.out` (expo-out default), `tween()`, `sp()` — motion.ts |
| background | `GradientBG` (drifting brand light blobs) |
| depth & atmosphere | `Particles` (parallax by depth, `burstAt`), `FilmGrain`, `Vignette` |
| camera | `Camera` push-in/pull-out, pan, roll, handheld `shake` |
| motion blur | `<CameraMotionBlur shutterAngle={180} samples={6}>` (@remotion/motion-blur) — only around fast-moving layers (cost × samples) |
| accents | `LightSweep`, `Flash`, `Shockwave` |
| transitions | `zoomBlur`, `glitchSlice`, `lightLeak`, `whipPush` + @remotion/transitions built-ins |
| icons | `Icon` with `draw` 0→1 stroke-on |
Add new reusable pieces to `src/lib` (not inside a project) and export them.

## Principles that make it cinematic
1. **Every frame has 3 depth planes**: background (gradient/texture, slow), midground (hero, medium), foreground (particles/grain/vignette, fastest). Parallax = different speeds.
2. **Camera is always alive**: 2–8 % push or drift per scene; ease the camera with `EASE.inOut`, elements with springs.
3. **Overlap, don't queue**: stagger 3–6 f between siblings; next element starts before the previous settles.
4. **Anticipation + follow-through**: slams overshoot (`punch`), heavy objects settle (`heavy`), UI never bounces (`snappy`).
5. **Light tells the eye**: one glow/sweep per scene on the thing to look at; dim everything else (vignette).
6. **Contrast of energy**: quiet beat (soft) before the hit; hit = flash + shockwave + impact SFX on the same frame.
7. Determinism: no `Math.random`, `Date`, CSS transitions/animations or `useFrame` clocks — derive everything from `useCurrentFrame()`; use `rand(seed)`.

## Performance
Blur filters and many particles are the cost drivers on CPU renders: keep particles ≤ 120, blur ≤ 30 px, motion blur samples ≤ 8. Use `--scale=0.5` stills to iterate.

Other engines when they fit better: HyperFrames (HTML/GSAP, `hyperframes` skill) for registry blocks and web-native layouts; Lottie (`@remotion/lottie`) for designer-made animations; GSAP timelines can be scrubbed by frame (`tl.seek(frame/fps)`), never played in real time.
