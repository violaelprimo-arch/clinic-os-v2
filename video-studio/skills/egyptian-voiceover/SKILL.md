---
name: egyptian-voiceover
description: Free Egyptian-Arabic voiceover (male energetic ad read by default) with Edge TTS - writing the read in Egyptian dialect, pronunciation via tashkeel, rate/pitch/pauses, per-line caching and word timings for sync and captions. Use for فويس أوفر / تعليق صوتي مصري, or any Arabic TTS. No paid TTS without the user's explicit OK.
---

# Egyptian voiceover (Edge TTS, free)

Script: `scripts/vo.py <script.json> <out_dir>` (run with the studio venv Python). Produces per line `<id>.wav` (48 kHz, trimmed, compressed, -16 LUFS) and `timing.json` `{id: {duration, words:[{w,start,end}]}}`. Lines are cached by hash of voice+rate+pitch+text: only edited lines re-synthesize.

Voices: `ar-EG-ShakirNeural` (male, default for ads) · `ar-EG-SalmaNeural` (female). Neighbour dialect fallback: `ar-SA-HamedNeural`.

## Ad-read settings (male, energetic)
- Global `rate: "+10%".."+14%"`, `pitch: "+2Hz".."+5Hz"`. Hype words/CTA: own line with `pitch +5Hz`. Calm/premium: `rate +0%`, `pitch -2Hz`.
- **Pauses**: the engine adds ~0.6–0.8 s after `.` and `!`, ~0.3 s after `،`. For tight beat-synced lists, put each word on its **own line** and place lines on beats in the composition (that beats any pause markup). For a breath, end a line with `،`.
- Emphasis: short lines + `!`; avoid ALL-long sentences (> 12 words) in ads.

## Writing Egyptian dialect for TTS
- Write as spoken: «لسّه، بتدوّر، النهارده، موبايلك، يلّا، كده، دلوقتي، عشان، مش».
- Add **shadda/tashkeel only where pronunciation is ambiguous** (لسّه، بتدوّر، يلّا). Full tashkeel makes the read stiff.
- Brand names in Arabic script as pronounced («يلّا كلينك»); English acronyms spelled the way you want them said.
- Numbers as words if a specific reading matters («خمسين جنيه»).
- Review every line by listening (render `<id>.wav`) — check: stress on key word, no MSA-sounding words, no clipped end.

## Sync
- Place each line with `<Sequence from={VO_AT[id]}>`; derive on-screen word timing from `timing.json` words (`start` is relative to line start, leading silence trimmed).
- Scene length = line duration + 0.3–0.6 s, then snap to the beat grid (beat-sync skill).
- Duck music under VO (sound-design).

## Reliability
The free service drops connections sometimes (`ConnectionClosedBeforeAudio`): the script retries with backoff and saves after each line; just re-run it. Behind a proxy it passes `$HTTPS_PROXY` to the websocket. Requires network access to `speech.platform.bing.com`.

Paid alternatives (ElevenLabs, HeyGen, OpenAI TTS) — only if the user explicitly approves cost and keys.
