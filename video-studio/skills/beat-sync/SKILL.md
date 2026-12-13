---
name: beat-sync
description: Lock cuts, text slams and pulses to music - beat/downbeat/onset detection with librosa, a beat grid in frames, snapping a scene list to beats, beat-driven pulse animation. Use when syncing animation or edits to music, مزامنة مع الإيقاع / البيت.
---

# Beat sync

1. Analyze the track: `python scripts/beats.py <audio> --fps 30 --grid [--bpm 120] [--out beats.json]` (`--grid` = fitted steady grid phase-locked to the kick; use for any fixed-tempo music) → `{bpm, beats[s], downbeats[s], onsets[s], beat_frames, downbeat_frames}`. Generated studio beds already ship `*.beats.json` (exact grid).
2. Snap the storyboard: `python scripts/beats.py <audio> --fps 30 --snap 120,240,330` prints each requested frame moved to the nearest beat frame (and the delta). Cuts go on **downbeats** for big moments, on beats for normal cuts; text slams on beats or on the VO word (VO wins if they conflict by > 3 f).
3. In Remotion: `beatPulse(frame, fps, beats, decay)` (src/lib/motion.ts) returns 1 on each beat decaying to 0 → drive scale (×0.02–0.05), glow, background brightness. Never pulse text that's being read.
4. Trailer pacing: half-time (every 2 beats) for intro, every beat in the build, 8th-notes (beat/2) only for flash montages ≤ 1 s.

At 30 fps: 120 BPM = 15 f/beat · 128 BPM = 14.06 f · 100 BPM = 18 f. Pick a BPM that divides your fps cleanly when you generate the music (120 @30, 150 @30, 120/90 @60) to avoid drift.
