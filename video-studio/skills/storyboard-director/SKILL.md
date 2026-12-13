---
name: storyboard-director
description: Entry point for producing ANY video (ad, promo, reel, explainer, logo sting). Runs the 12-stage production pipeline - idea analysis, script, storyboard, visual identity, VO, timing, motion, audio, visual QC, audio QC, fixes, export - and tells you which single skill to load at each stage. Use first when asked to make, plan or storyboard a video, اعمل فيديو / إعلان / ستوري بورد.
---

# Storyboard Director — the production pipeline

You own the plan and the gates. Load other skills **only at the stage that needs them** (table below); never load them all.

## The 12 stages (each ends with a gate; do not skip gates)

| # | Stage | Output file (in `projects/<slug>/`) | Load skill |
|---|-------|-------------------------------------|-----------|
| 1 | Idea analysis | `brief.md` (template: references/brief.md) | — |
| 2 | Script | `script.json` (VO lines) + on-screen text | egyptian-voiceover (only if Arabic VO) |
| 3 | Storyboard | `storyboard.json` (schema: references/storyboard-schema.md) | type skill: saas-product-video / logo-animation / social-media-video / educational-motion |
| 4 | Visual identity | palette, fonts, motion feel in `brief.md` | arabic-typography (if Arabic), color-grading (if footage) |
| 5 | Voiceover | `public/<slug>/vo/*.wav` + `timing.json` | egyptian-voiceover |
| 6 | Scene timing | frame table in `storyboard.json` | beat-sync |
| 7 | Motion graphics | `src/projects/<slug>/*.tsx` | cinematic-motion (+ 3d-motion-graphics only if 3D) |
| 8 | Music + SFX | spotting list in composition | sound-design |
| 9 | Visual review | contact sheet | video-quality-control |
| 10 | Audio/sync review | qc.py report | video-quality-control |
| 11 | Fix | re-render changed scenes only | (skill that owns the bug) |
| 12 | Export | mastered MP4s | professional-video-editing (+ social-media-video for multi-format) |

**Gates**: 1→2 brief has audience, single message, CTA, duration, formats. 3→4 every scene has a purpose, a VO line or reason for silence, and a transition. 6→7 every scene boundary sits on a VO end or a beat. 9/10 → 12 qc.py exits 0 and the contact sheet was looked at once.

## Storyboard rules
- Hook in the first 1.0 s (motion + text within frame 15). Single idea per scene. 2–4 s per scene for ads; ≤ 1.5 s cuts for reels.
- Write durations from the **VO timing**, never guess: scene = VO line + 0.3–0.6 s air, then snap to beat (beat-sync).
- Structure presets: Ad 15 s = Hook (0–4) / Problem→Features (4–8) / Product proof (8–11) / Logo + CTA (11–15). 30 s doubles the middle. Explainer = Question / Concept / Example / Recap.
- Each scene lists: id, frames, VO id, on-screen text, visual, camera move, transition-out, SFX cues.

## Production layout (Motion Studio)
```
src/lib/          reusable library (motion, effects, typography, transitions, icons, three/)  — reuse first
src/projects/<slug>/  compositions;  projects/<slug>/ brief, script, storyboard
public/sfx  public/fonts  public/brand  public/<slug>/vo
```
Register compositions in `src/Root.tsx` per format (Landscape/Vertical/Square).

## Token discipline
- Never read frames one by one; one contact sheet per review pass. Proxy stills (`--scale=0.5`) at 3–4 key frames before the first full render.
- Re-render only changed compositions; VO is cached by text hash; don't re-synthesize unchanged lines.
- No paid AI service or API key without explicit user approval.

Example: `references/example-15s-ad.md` (the studio's Yalla Clinic 15 s demo, scene by scene).
