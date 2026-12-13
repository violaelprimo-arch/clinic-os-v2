# 3D — snippets

## Deterministic rotation + light motion (R3F in Remotion)
```tsx
const frame = useCurrentFrame();
<ThreeCanvas width={width} height={height} camera={{position: [0, 0, 9], fov: 35}}>
  <pointLight position={[Math.sin(frame / 18) * 6, 4, 6]} intensity={120} />
  <mesh rotation={[0.3, interpolate(frame, [0, 120], [-0.5, 0.5]), 0]}>
    <boxGeometry args={[2, 2, 2]} /><meshPhysicalMaterial color="#087CF4" clearcoat={1} roughness={0.15} />
  </mesh>
</ThreeCanvas>
```
Reference implementation: `src/lib/three/HeroCross.tsx` (rounded-box cross, orbit rings, 3 lights).

## Camera orbit
`camera.position = [Math.sin(a) * r, h, Math.cos(a) * r]` with `a = interpolate(frame, [0, 150], [-0.4, 0.4])` — set via `<PerspectiveCamera makeDefault position={...} />` from drei and `lookAt` in a ref effect keyed on frame.

## Blender tested command (CPU, Ubuntu build without OIDN → denoise auto-off)
`blender -b -P scripts/blender_logo.py -- --text "YALLA" --out out/blender/test_ --frames 12 --res 640x360 --samples 12` → 12 PNGs in ~4 s.
