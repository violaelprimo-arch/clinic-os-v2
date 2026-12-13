---
name: 3d-motion-graphics
description: 3D in videos - React Three Fiber/Drei inside Remotion (@remotion/three) for real-time 3D heroes, products, logos, rings, particles, dynamic lights; Blender headless Python for extruded logos, photoreal renders and image sequences. Use for any 3D object, 3D camera move or 3D logo, موشن ثري دي.
---

# 3D motion graphics

## Choose the engine
| Need | Engine |
|---|---|
| stylized 3D hero, extruded shapes, orbiting rings, UI cards in 3D, fast iteration | **R3F in Remotion** (`ThreeCanvas`) |
| photoreal materials, glass/caustics, physics, heavy geometry, imported .blend/.fbx | **Blender** headless → PNG sequence → `<Img>`/`<OffthreadVideo>` in Remotion |
| subtle 2.5D (cards tilting) | CSS `perspective` + `rotateX/Y` (cheapest) |

## R3F in Remotion — rules
- Wrap in `<ThreeCanvas width height camera>` from `@remotion/three` (not `<Canvas>`).
- **Everything from `useCurrentFrame()`**: no `useFrame`, no `<Float>`, no `OrbitControls`, no clocks → otherwise frames differ between render workers.
- No network assets at render time: no `<Environment preset>` (downloads HDRI). Light with point/spot/area lights, emissive materials, or ship an `.hdr` in `public/` and load via `staticFile`.
- Materials: `meshPhysicalMaterial` (clearcoat 1, roughness 0.1–0.2) for glossy brand objects; emissive torus/lines for neon.
- Keep the object face-on: wide rotations make flat logos read edge-on. Rotate ±30°, sell 3D with moving lights instead.
- Render: `--gl=angle` (GPU) / `--gl=swangle` (CPU, slower). Example: `src/lib/three/HeroCross.tsx`.
- Fonts in 3D: drei `<Text3D>` needs a typeface JSON (Latin only usually); Arabic 3D text → render Arabic as 2D plane (`<Html>` is not rendered — use a texture from canvas) or extrude in Blender from SVG/curves.

## Blender (headless)
`blender -b -P scripts/blender_logo.py -- --text "YALLA" --out out/blender/logo_ --frames 60 [--svg logo.svg] [--color "#087CF4"] [--engine CYCLES|BLENDER_EEVEE_NEXT|BLENDER_WORKBENCH]`
Builds an extruded, bevelled logo/text (or imported SVG), 3-point lights, a camera dolly + rotation, renders a transparent PNG sequence. CPU: use CYCLES with 16–32 samples + denoise, or EEVEE on GPU machines. Import in Remotion: `<Img src={staticFile(\`blender/logo_\${String(frame+1).padStart(4,'0')}.png\`)} />`.
