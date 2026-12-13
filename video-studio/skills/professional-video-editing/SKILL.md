---
name: professional-video-editing
description: Editing craft and delivery - cutting/pacing rules, transition choice, proxies, render presets and the final master (H.264 yuv420p + AAC, loudness, faststart) for 1080p/vertical/square/4K at 30/60 fps. Use for مونتاج, trimming/assembling footage, choosing transitions, rendering or exporting the final video.
---

# Professional editing & delivery

## Cutting craft
- Cut on action or on a beat/VO end; never mid-word. J-cut (audio leads picture 4–8 f) into a new scene for flow; L-cut to let a line land over the next shot.
- Pace: ads 1–3 s shots, explainer 3–6 s, reels ≤ 1.5 s in the first 3 s. Vary shot length; three equal cuts in a row feel mechanical.
- Transitions are punctuation, not decoration: hard cut (default) · zoomBlur/whip (energy, same idea continues) · glitch (tech/problem) · lightLeak/fade (time passes, premium) · match cut (shape/colour continuity). Max 3 transition types per video. RTL stories move right→left (`whipPush(1)`).
- Built-ins in `@remotion/transitions/*` (fade, slide, wipe, flip, clockWipe, iris, cube, crossZoom, filmBurn…) + studio `src/lib/transitions.tsx`.
- Footage: stabilize (`vidstabdetect/vidstabtransform`), conform fps, grade via color-grading. ffmpeg syntax → installed `ffmpeg` skill.

## Proxy → final (saves time and tokens)
1. Stills: `npx remotion still src/index.ts <Comp> out/qc/f<N>.jpg --frame=<N> --scale=0.5`.
2. Proxy video: `python scripts/export.py proxy <Comp>` (scale 0.5, CRF 28, fast).
3. Final: `python scripts/export.py final <Comp> [--fps 60] [--scale 2]` → render + master → `out/final/<Comp>.mp4`.
4. Unchanged compositions are not re-rendered (export.py hashes src/ + public/ inputs into `out/.cache`).

## Delivery specs (export.py `master`)
- H.264 High, **yuv420p, BT.709 tv range**, CRF 16 (slow preset), GOP 2 s, `+faststart`.
- AAC-LC 320 kb/s 48 kHz stereo, two-pass loudnorm **−14 LUFS, −1.5 dBTP**.
- Formats: 1920×1080, 1080×1920, 1080×1080 (compositions `-Landscape/-Vertical/-Square`); **4K 3840×2160** = Landscape with `--scale 2` (only if the machine has ≥ 16 GB RAM and time; ~4× render time).
- 60 fps: compositions are authored at 30; for true 60 render a 60 fps composition (all timing is in seconds→frames via `f()`), don't frame-double.
Render flags: `--gl=angle` with a GPU; `--gl=swangle` on CPU-only machines. Set `REMOTION_BROWSER` to a local Chrome/Chromium if the download host is blocked.
