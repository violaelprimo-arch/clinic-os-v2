---
name: saas-product-video
description: SaaS/app promo and product demo videos - capture real UI screenshots or scroll recordings with Playwright, rebuild key screens as animated UI mockups, cursor and click choreography, zoom-to-feature, feature-benefit structure. Use for فيديو منتج / SaaS promo / app demo / UI animation, or turning a web app into a promo.
---

# SaaS product video

## Structure (30 s; scale proportionally)
Hook pain (0–3) → product name + promise (3–6) → 3 features × 5 s (show, don't tell: UI doing the thing) → proof (numbers, logos, testimonial) → CTA end card (logo-animation).
One feature = one UI moment + one benefit line (≤ 6 words on screen).

## Getting the UI
1. **Real captures** (truthful, fast): `node scripts/capture.mjs <url> <out_dir> [--w 1440 --h 900 --scale 2] [--scroll] [--dark] [--selector ".card"]`
   → retina PNG of the page, optional per-selector crops, optional scroll video (WebM → convert with ffmpeg). Use test/demo accounts only; blur or replace any real personal data (patients, emails, phones).
2. **Rebuilt mockups** (crisper, animatable): recreate only the hero screens as React components with the product's tokens (colors, radius, fonts); animate rows with `snappy` springs, counters with `tween`, notifications with `bouncy`. Example: Scene C phone in `src/projects/demo15s/Demo15s.tsx`.
Mix both: capture for context shots, mockups for feature close-ups.

## Choreography
- Device frames: phone (radius 64, 16 px bezel), browser (top bar with 3 dots + URL pill), floating cards (shadow `0 50px 120px rgba(0,0,0,.35)`), tilt with `perspective` rotateY −18→−6°.
- Cursor: SVG arrow moving on an eased bezier path, 0.4–0.7 s per move, click = scale 0.9 + ripple + click SFX; never teleport.
- Zoom-to-feature: `Camera` zoom 1→1.6 centred on the element, dim the rest (overlay 40 % black with a cut-out), add a callout label.
- Type into fields at 18–25 chars/s with a caret.
- Keep UI text readable: ≥ 28 px at 1080p; never show more than ~40 words of UI at once.

For full template-driven product films (Ink Press, 124 shot cards), the installed `video-shotcraft` skill is the heavy option.
