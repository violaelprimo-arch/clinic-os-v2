---
name: sound-design
description: Music, SFX and mix for videos - spotting sheet, the studio's royalty-free synthesized SFX/music library, layering whooshes/impacts/risers to motion, VO ducking, loudness targets. Use for مؤثرات صوتية / موسيقى / ميكس, adding or fixing audio in a Remotion or ffmpeg project.
---

# Sound design

## Library (owned, commercial-safe)
`scripts/sfx_gen.py [out=public/sfx] [--bpm 120 --bars 8]` synthesizes: whoosh, whoosh_short, swipe, impact, sub_boom, riser (2 s), reverse_riser, click, pop, tick, shimmer, glitch, ding + `music_bed_<bpm>.wav` and `music_bed_<bpm>.beats.json`. Regenerate any bpm/length to fit the cut (e.g. `--bpm 128 --bars 16` for 30 s).
External sounds: only CC0 / royalty-free with a commercial license saved next to the file (`<name>.LICENSE.txt`). Never ship ripped or "free download" audio of unknown license.

## Spotting (write as a list in the composition: `[frame, name, volume]`)
| Motion event | Sound | Offset |
|---|---|---|
| scene transition (zoom/whip) | whoosh_short / swipe | start 2–4 f before the cut peak |
| glitch transition | glitch | on transition start |
| text/card slam | impact (0.4) | exactly on the frame the element lands |
| logo hit | impact + sub_boom (0.7) | same frame; add shimmer +12 f |
| build-up into reveal | riser | end exactly on the hit frame (start = hit − riser length) |
| UI element pop | pop / click (0.35) | on spring start |
| notification / success | ding | on appear |
| opening | reverse_riser into sub_boom | 0 → 4 f |
Restraint: max ~1 accent per 0.5 s; let VO words breathe.

## Mix
- VO is king: VO around −16 LUFS pre-mix; music bed 0.4 → **ducked to 0.2** while VO plays (±4 f pads), fade in 8 f, fade out last 1 s. Pattern: `voActive(frame)` in `src/projects/demo15s/Demo15s.tsx`.
- SFX 0.3–0.75 relative; sub_boom only on 1–2 hero moments.
- Final master target: **−14 LUFS integrated, ≤ −1 dBTP** for social (YouTube/Instagram/TikTok); −16 for web/podcast-like. Mastering is done by professional-video-editing `export.py master` (two-pass loudnorm), verified by video-quality-control.
- ffmpeg-only projects: `amix`/`adelay` per cue, `sidechaincompress` for ducking (see installed `ffmpeg` skill for syntax).
