# Social — snippets

## Safe-zone guide overlay (dev only; remove before final render)
```tsx
const SafeZones = () => { const {width, height} = useVideoConfig(); if (height <= width) return null;
  return <AbsoluteFill style={{pointerEvents: 'none'}}>
    <div style={{position: 'absolute', left: 90, right: 90, top: 220, bottom: 440, outline: '3px dashed #f0f'}} />
  </AbsoluteFill>; };
```

## Render all formats
```bash
for c in Demo15s-Landscape Demo15s-Vertical Demo15s-Square; do python ../professional-video-editing/scripts/export.py final $c; done
```

## Captioned vertical
Composition `Demo15s-Captioned` (`captions: true`) → word-highlight captions from VO timing.

## Hook patterns (first 1 s)
- Question in big type + sound hit on frame 0 («لسّه بتدوّر…؟»)
- Result first, then "how": final state for 0.7 s, rewind glitch, start.
- Number shock: huge counter animating to the key stat.
