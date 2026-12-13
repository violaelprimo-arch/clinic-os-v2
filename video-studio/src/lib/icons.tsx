import React from 'react';

/** Studio-owned line icons (24x24 grid, stroke-based) — free for commercial use. Animate `draw` 0..1 to stroke them on. */
const P: Record<string, string[]> = {
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v5', 'M16 3v5', 'M8 14h3v3H8z'],
  prescription: ['M6 3h9l4 4v14H6z', 'M15 3v4h4', 'M9 11h6', 'M9 15h6', 'M9 19h3'],
  wallet: ['M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3z', 'M3 7l12-4v4', 'M16 13h3'],
  phone: ['M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M11 18h2'],
  check: ['M4 12l5 5L20 6'],
  pulse: ['M2 12h5l2-5 4 10 2-5h7'],
  users: ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M2 21a7 7 0 0 1 14 0', 'M17 11a3 3 0 1 0 0-6', 'M22 21a6 6 0 0 0-5-6'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
  chart: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
  play: ['M7 4l13 8-13 8z'],
  star: ['M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z'],
  spark: ['M12 2v6', 'M12 16v6', 'M2 12h6', 'M16 12h6', 'M5 5l4 4', 'M15 15l4 4', 'M19 5l-4 4', 'M9 15l-4 4'],
};
export type IconName = keyof typeof P;
export const ICONS = Object.keys(P) as IconName[];

export const Icon: React.FC<{name: IconName; size?: number; color?: string; stroke?: number; draw?: number}> = ({
  name, size = 64, color = '#02CFF3', stroke = 1.8, draw = 1,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    {P[name].map((d, i) => (
      <path key={i} d={d} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - Math.min(1, Math.max(0, draw * P[name].length - i))} />
    ))}
  </svg>
);
