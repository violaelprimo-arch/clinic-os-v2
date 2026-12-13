import React from 'react';
import {ThreeCanvas} from '@remotion/three';
import {RoundedBox} from '@react-three/drei';
import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {sp} from '../motion';

/**
 * Glossy 3D medical cross with orbiting rings and moving key light (dynamic lighting).
 * Offline-safe: no HDRI/CDN fetches. Render with --gl=angle (or swangle on machines without GPU).
 */
const Cross: React.FC<{spin: number; color: string}> = ({spin, color}) => (
  <group rotation={[0.35 + spin * 0.15, spin, 0.08]}>
    {[[2.6, 0.85], [0.85, 2.6]].map(([w, h], i) => (
      <RoundedBox key={i} args={[w, h, 0.85]} radius={0.3} smoothness={6}>
        <meshPhysicalMaterial color={color} roughness={0.15} metalness={0.25} clearcoat={1} clearcoatRoughness={0.08}
          emissive={color} emissiveIntensity={0.18} />
      </RoundedBox>
    ))}
  </group>
);

export const HeroCross: React.FC<{color?: string; ring?: string; enterAt?: number}> = ({color = '#087CF4', ring = '#02CFF3', enterAt = 0}) => {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const s = sp(frame, fps, 'heavy', enterAt);
  const spin = interpolate(frame, [0, 130], [-0.55, 0.55]); // keep the face toward camera: wide spins read as a blob edge-on
  const lightX = Math.sin(frame / 18) * 6;
  return (
    <ThreeCanvas width={width} height={height} camera={{position: [0, 0, 9], fov: 35}}>
      <ambientLight intensity={0.35} />
      <pointLight position={[lightX, 4, 6]} intensity={120} color="#ffffff" />
      <pointLight position={[-5, -3, 2]} intensity={60} color={ring} />
      <spotLight position={[0, 8, -4]} angle={0.5} intensity={200} color="#77E7FF" />
      <group scale={s * 1.1}>
        {/* never use drei <Float>/useFrame clocks: everything must derive from the frame number */}
        <group position={[0, Math.sin(frame / 20) * 0.12, 0]}><Cross spin={spin} color={color} /></group>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[Math.PI / 2 + i * 0.6 + frame * 0.01, i * 1.1, frame * 0.02 * (i % 2 ? 1 : -1)]}>
            <torusGeometry args={[2.6 + i * 0.45, 0.025, 16, 160]} />
            <meshStandardMaterial color={ring} emissive={ring} emissiveIntensity={1.4} />
          </mesh>
        ))}
      </group>
    </ThreeCanvas>
  );
};
