# Educational — examples

Tested: `manim -ql --media_dir out/manim scripts/manim_arabic_demo.py ArabicLesson` → 480p15 MP4 in ~4.5 s (Arabic text shaped correctly via Pango, no LaTeX needed).

## Bring Manim output into a branded Remotion explainer
```tsx
<Sequence from={30}><OffthreadVideo src={staticFile('manim/ArabicLesson.mp4')} /></Sequence>
<Sequence from={30}><Audio src={staticFile('lesson/vo/s2.wav')} /></Sequence>
```
## Lesson timing (VO at rate +0%)
Concept scene = VO duration + 1.5 s hold. Recap bullets: one per VO sentence, appear on the sentence's first word.
