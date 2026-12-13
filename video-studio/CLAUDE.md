# Motion Studio

Video production workspace (Remotion 4 + HyperFrames + Blender + Manim + ffmpeg). Arabic/RTL first.

## Start every video with the `storyboard-director` skill
It runs the 12-stage pipeline and names the ONE skill to load per stage. Do not load all skills.

## Layout
- `src/lib/` reusable library (motion, effects, typography, transitions, icons, three/) — reuse before writing new code
- `src/projects/<slug>/` compositions · `projects/<slug>/` brief, script.json, storyboard.json
- `public/` fonts (OFL Arabic), sfx (owned), brand, `<slug>/vo`
- `skills/` the 14 studio skills (source of truth; installed to `~/.claude/skills`)
- `library/` luts · `out/` renders (git-ignored except `out/final`)

## Commands
- Preview: `npm run studio` → http://localhost:3000
- Still: `npx remotion still src/index.ts <Comp> out/qc/f.jpg --frame=N --scale=0.5`
- Final: `python skills/professional-video-editing/scripts/export.py final <Comp>` (cached render + master)
- QC: `python skills/video-quality-control/scripts/qc.py out/final/<Comp>.mp4 --expect 1920x1080 --fps 30`
- Python = `.venv` (Windows: `.venv\Scripts\python`)

## Rules
- Deterministic renders: everything from `useCurrentFrame()`; no Math.random/clocks/CSS animations.
- Arabic: animate words, never letters; `dir="rtl"`; studio fonts only.
- Review with contact sheets and proxy stills, never frame-by-frame reads.
- No paid AI/TTS/API or external upload without the user's explicit approval. HyperFrames telemetry off (`HYPERFRAMES_NO_TELEMETRY=1`).
