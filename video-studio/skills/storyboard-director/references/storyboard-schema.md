# storyboard.json schema

```json
{
  "slug": "demo-15s", "fps": 30, "duration_frames": 450, "bpm": 120,
  "formats": ["Landscape", "Vertical", "Square"],
  "scenes": [
    {
      "id": "A", "from": 0, "frames": 126, "purpose": "hook: pain point",
      "vo": "s1", "vo_at": 6,
      "on_screen": "لسّه بتدوّر في الورق، وزحمة العيادة مش بتخلص؟",
      "visual": "3D glossy cross + orbit rings, particles, brand gradient",
      "camera": "slow pull-out 1.12→1.0, roll -1.5°",
      "transition_out": {"type": "zoomBlur", "frames": 12, "sfx": "whoosh_short"},
      "sfx": [{"at": 0, "name": "reverse_riser"}, {"at": 4, "name": "sub_boom"}]
    }
  ]
}
```
Rules: `from` of scene N+1 = `from + frames - transition_frames` of scene N (TransitionSeries overlap).
`vo_at` is absolute frame. Keep this file the single source for timing; the composition constants mirror it.
