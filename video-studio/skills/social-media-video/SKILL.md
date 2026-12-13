---
name: social-media-video
description: Reels/TikTok/Shorts/feed videos - 9:16, 1:1 and 16:9 variants from one composition, platform safe zones, 1-second hooks, burned-in word captions, loop endings, per-platform export specs. Use for ريلز / تيك توك / شورتس / بوست سوشيال, or making vertical and square versions of a video.
---

# Social media video

## Specs
| Platform | Ratio / size | Length | Notes |
|---|---|---|---|
| Reels / TikTok / Shorts | 9:16 1080×1920, 30 or 60 fps | 7–60 s | captions burned in; music under 0.35 |
| Feed (IG/FB/LinkedIn) | 1:1 1080×1080 or 4:5 1080×1350 | 6–30 s | works muted |
| YouTube / web / TV | 16:9 1920×1080 (4K optional) | any | −14 LUFS |
All: H.264 + AAC, mastered by professional-video-editing `export.py`.

## Safe zones (9:16, at 1080×1920)
Keep text/logos inside **x 90–990, y 220–1480**. Bottom 440 px = captions/UI of the app (username, buttons); top 220 px = status/progress bar; right 120 px = like/share column (TikTok/Reels). Captions sit at bottom ≈ 300–420 px above the edge.

## One composition, many formats
Author with `useVideoConfig()` → `portrait = height > width`, `k = min(width, height)/1080` and scale all sizes by `k`; switch row↔column layouts on `portrait` (pattern: `useLayout()` in demo15s). Register `-Landscape / -Vertical / -Square` in `src/Root.tsx`. Never just crop a 16:9 render to 9:16.

## Retention craft
- Frame 0 is the thumbnail: big text + face/product already visible, no fade-in from black.
- Hook ≤ 1 s, pattern interrupt every 2–3 s (cut, zoom, color pop), payoff before 70 % of the length.
- Captions: word-highlight (`Captions` from VO timing), ≤ 4 words per line in vertical, high contrast pill. Enable via the `captions` prop (`Demo15s-Captioned` example).
- Loop: last frame visually matches the first (same background/colour) so autoplay loops feel seamless.
- CTA in the last 2 s + on-screen handle.
