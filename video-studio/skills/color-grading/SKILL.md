---
name: color-grading
description: Color grading and looks for footage and rendered video - generate .cube LUTs (teal-orange, warm film, cool tech, bleach bypass, brand tint), apply with ffmpeg lut3d, contrast/saturation/curves, and check with waveform/vectorscope sheets. Use for تلوين / color grade / look, footage that looks flat, dull or mismatched between shots.
---

# Color grading

1. **Normalize first** (per clip): exposure + white balance so shots match: `eq=brightness=0.02:contrast=1.08:saturation=1.05`, `colortemperature=temperature=5600` (ffmpeg ≥ 5). Log footage: apply the camera's technical LUT before the look.
2. **Look**: `python scripts/make_luts.py <out_dir>` writes 33³ `.cube` LUTs: `teal_orange`, `warm_film`, `cool_tech`, `bleach_bypass`, `brand_tint` (`--tint "#087CF4"`). Apply: `ffmpeg -i in.mp4 -vf "lut3d=luts/teal_orange.cube,format=yuv420p" -c:a copy out.mp4`. Blend strength: `split[a][b];[b]lut3d=..[g];[a][g]blend=all_opacity=0.6`.
3. **Check**: `python scripts/scopes.py <video> [--t 3.5]` → one image with frame + waveform + vectorscope. Skin tones on the vectorscope skin line; blacks ≥ 16, whites ≤ 235 (tv range) on the waveform.
4. Motion graphics (Remotion) are graded at the design level: palette from the brand, `Vignette`, `FilmGrain`, CSS `filter: contrast() saturate()` on a wrapper — no LUT needed unless matching footage.

Rules: grade after the edit is locked; same LUT strength across a sequence; never crush brand colors (check the logo hex after grading); keep final export bt709 tv range (export.py master does it).
