---
name: educational-motion
description: Explainer and lesson videos - pacing for learning, step reveals, diagrams, equations and graphs with Manim (Arabic text supported via Pango), whiteboard-style builds and recap cards, combined with Remotion for branding and VO. Use for فيديو تعليمي / شرح / explainer / math or science animation.
---

# Educational motion

## Teaching structure
Question/hook (why care) → one concept per scene → worked example → common mistake → recap (3 bullets) → next step. 120–150 spoken words/min (slower than ads: Edge TTS `rate +0%`).

## Rules for clarity
- One new idea on screen at a time; reveal in the order it is spoken (sync to VO word timings).
- Highlight = color + scale 1.05, not motion; keep 70 % of the frame static while explaining.
- Labels close to what they label; arrows animate along their path (stroke draw).
- Hold each finished state ≥ 1.5 s before moving on; recap uses the same visuals as the lesson.
- Arabic: RTL reading order for steps (right → left), equations stay LTR inside `dir="ltr"` blocks.

## Engines
- **Manim** (math, geometry, graphs, transformations): `manim -qm scripts/manim_arabic_demo.py ArabicLesson` (`-ql` for proxy, `-qh` 1080p60, `-qk` 4K). Arabic: `Text("...", font="Cairo")` shapes correctly via Pango; LaTeX (`MathTex`) needs a TeX install — use `Text`/`DecimalNumber` if TeX is missing. Output MP4 → `<OffthreadVideo>` in Remotion for branding, VO and captions.
- **Remotion** for diagrams built from DOM/SVG, kinetic text and branded framing.
- **HyperFrames** registry has chart/map/explainer blocks (`hyperframes-registry` skill).

Template script: `scripts/manim_arabic_demo.py` (title, equation build, axes with animated graph, Arabic recap).
