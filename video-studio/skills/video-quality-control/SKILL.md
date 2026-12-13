---
name: video-quality-control
description: Verify a rendered video before delivery - automated specs/loudness/black/freeze/silence checks, one contact sheet for visual review, a sync and Arabic-text checklist, and how to report results honestly. Use after any render, before saying a video is done, for مراجعة / QC / فحص الجودة.
---

# Video QC

## 1. Automated (always)
`python scripts/qc.py <video.mp4> --expect 1920x1080 --fps 30 [--lufs -14]` → PASS/WARN/FAIL lines + contact sheet `<video>.sheet.jpg` (6×3 tiles with timecodes). Exit 1 on FAIL. Checks: H.264 yuv420p, AAC 48k, resolution, fps, duration, faststart, loudness ±1.5 LU, true peak ≤ −1 dBTP, black frames, frozen frames, silences > 1.5 s.

## 2. Visual (one look, not frame-by-frame)
Read the contact sheet once. Look for: text overlapping objects or cut by frame edges; elements outside safe zones (social-media-video); Arabic letters disconnected or reversed; empty/dead tiles; inconsistent digits/fonts; 3D objects edge-on or clipped; transition tiles that show broken layouts. Zoom only into a suspicious moment with a single `remotion still` at full res.

## 3. Audio & sync
- Listen-equivalent checks without playing: qc.py loudness + silence; VO lines start on their planned frame (`VO_AT` vs timing.json); every visual slam has its SFX in the spotting list on the same frame; music ducked under VO; nothing clips (true peak).
- Captions: words appear ≤ 2 f before they are spoken, never after.

## 4. Fix loop
Fix the owning code → proxy still of the changed scene → full render only of the changed composition → rerun qc.py. Max 3 loops, then report remaining issues.

## 5. Report honestly
List each check as PASS / WARN / FAIL with the measured value. Never call a video done if qc.py failed or the sheet wasn't reviewed. State what was *not* verifiable (e.g. "no human listening test").
