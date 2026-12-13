# Worked example — Yalla Clinic 15 s ad (src/projects/demo15s/Demo15s.tsx)

| Scene | Frames | VO (Egyptian, ar-EG-ShakirNeural) | Visual | Out |
|---|---|---|---|---|
| A Hook | 0–126 | s1 @6: «لسّه بتدوّر في الورق، وزحمة العيادة مش بتخلص؟» | R3F glossy cross, rings, particles, word-by-word rise | zoomBlur 12f + whoosh |
| B Features | 114–240 | s2a/b/c on beats 120/150/180: «مواعيد! روشتات! حسابات!» | 3 glass cards slam + icon stroke-draw + flash, beat pulse | glitchSlice + glitch |
| C Proof | 228–336 | s3 @240: «كله بقى في مكان واحد، ومن موبايلك!» | phone UI mock, rows pop, notification, camera move + motion blur, light sweep | whipPush (RTL) + swipe, riser into D |
| D Logo/CTA | 324–450 | s4 @330: «يلّا كلينك. ابدأ النهارده!» | impact + shockwave + particle burst, logo heavy spring, CTA pill on word «ابدأ» | fade out music |

Lessons captured while making it:
- Edge TTS inserts long pauses after `.` — split punchy word lists into separate VO lines and place each on a beat.
- Wide 3D spins turn a flat logo edge-on (reads as a blob) — keep ±0.55 rad.
- Keep Arabic UI digits consistent (٠١٢…) inside one mockup.
