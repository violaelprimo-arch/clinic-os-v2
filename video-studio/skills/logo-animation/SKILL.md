---
name: logo-animation
description: Logo reveals and stings (2-6 s) - recipe catalog (impact hit, mask wipe, assemble, stroke draw, light sweep, glitch, 3D extrude, particle converge), timing beats and SFX pairing, end cards with CTA. Use for لوجو انيميشن / logo reveal / intro / outro / end card.
---

# Logo animation

## Prep the logo
- Prefer SVG (paths → stroke-draw, per-part assemble); PNG only for "whole logo" moves. Need a version for dark and for light backgrounds.
- Split into parts if possible: symbol, wordmark, tagline. Arabic wordmark parts = whole words (never letters).

## Recipe catalog (pick 1 primary + max 2 accents)
| Recipe | Build | SFX |
|---|---|---|
| **Impact hit** (ads) | logo `heavy` spring 0.4→1 + blur 20→0, `Flash` + `Shockwave` + `Particles burstAt` on the same frame | impact + sub_boom, shimmer +12 f |
| Mask wipe | `clipPath: inset(0 0 0 X%)` animated right→left for Arabic, left→right for Latin, EASE.inOut 18–24 f | swipe |
| Assemble | parts fly in from 3 directions, `snappy`, 4 f stagger, settle with 1 small overshoot | pop ×N then ding |
| Stroke draw | SVG paths `pathLength=1` + `strokeDashoffset` 1→0 (see `Icon` draw), then fill fade | tick ticks, riser end |
| Light sweep | `LightSweep` across the settled logo, once | shimmer |
| Glitch | `glitchSlice` transition into the logo, 8–12 f | glitch |
| 3D extrude | Blender `blender_logo.py --svg` sequence or R3F extruded shape (3d-motion-graphics) | whoosh + impact |
| Particle converge | `Particles` reversed burst (positions lerp from scattered to the logo center) | reverse_riser → impact |

## Timing (30 fps)
0–12 f anticipation (dark, riser tail) → hit frame → 12–30 f settle → 30–60 f sweep/tagline → hold ≥ 1.5 s for brand recall (≥ 2 s if CTA). Stings: 3–4 s total.

## End card
Logo + one CTA pill (verb in imperative: «ابدأ النهارده», «حمّل التطبيق») + URL/handle small. CTA appears on its VO word. Background keeps a slow drift so the last frames aren't frozen (QC freeze check).

Worked example: `SceneD` in `src/projects/demo15s/Demo15s.tsx`.
