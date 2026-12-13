---
name: arabic-typography
description: Arabic/RTL text in video - correct letter joining, word-level kinetic animation, font choice (Cairo, Alexandria, Tajawal, IBM Plex Sans Arabic, Changa), digits, tashkeel review, bidi mixing with English, captions. Use whenever on-screen text is Arabic, for خطوط عربية / نصوص عربية / RTL, or when letters look disconnected or reversed.
---

# Arabic typography for motion

## Non-negotiables
1. **Never split Arabic into letters** (per-char spans, SplitText chars, per-glyph GSAP) — it breaks contextual shaping. Animate **words or lines**. Letter-reveal effect → use a mask/clip-path wipe over the whole word moving right→left.
2. Every Arabic container gets `dir="rtl"`; flex rows reverse automatically — first item is on the right. Mixed Arabic+English: wrap the English run in `<bdi>` or `dir="ltr"` span.
3. Fonts load before render (`src/lib/fonts.ts` → `loadStudioFonts()`); never rely on system fallbacks (fallback = boxes or wrong joining).
4. Text in Python/MoviePy/Pillow: Pillow built with raqm (check `PIL.features.check('raqm')`) shapes natively: `draw.text(..., direction='rtl', language='ar')`; without raqm, reshape via `arabic_reshaper` + `bidi.get_display`. In Manim use `Text(..., font="Cairo")` (Pango shapes correctly).
5. `letter-spacing` must stay 0 on Arabic (spacing breaks joins). Use `font-weight`/size for emphasis; elongation only with real kashida (ـ) sparingly in display.

## Font roles (all OFL, in `public/fonts`)
| Font | Use |
|---|---|
| Alexandria 700–900 | punchy display, CTAs, logo-adjacent titles |
| Cairo 700–900 | kinetic type, headlines, captions (very legible) |
| Changa 700–800 | numbers, counters, sporty/tech |
| Tajawal 400–700 | UI mockups, light body |
| IBM Plex Sans Arabic 400–700 | corporate/SaaS body, data labels |
Pair max 2 families per video. Line-height 1.3–1.45 (Arabic ascenders/descenders + tashkeel need room).

## Digits & punctuation
- Pick one digit system per video: Arabic-Indic `٠١٢٣٤٥٦٧٨٩` for Egyptian consumer ads, Western for tech/SaaS. Helper: `toArabicDigits` (pattern in demo15s).
- Arabic comma `،`, question `؟`. Times «١٠:٣٠ ص».

## Review (run before render)
`python scripts/arabic_check.py <file.json|.txt|.tsx> [--fonts public/fonts]` flags: mixed digit systems, Latin punctuation inside Arabic, letter-spacing on Arabic, missing glyphs per font, partial tashkeel stats (pronunciation hint vs decorative), stray tatweel, double spaces, isolated letters (possible split bug).
Visual check: one proxy still per text-heavy scene; confirm joins (لا، ـه، ـة) at display sizes.

## Motion recipes (src/lib/typography.tsx)
`KineticWords` styles `rise` | `blur` | `slam`, `times` from VO word timings, `highlight` map for key words. `Captions` = word-highlight captions from VO timing (RTL pill).
