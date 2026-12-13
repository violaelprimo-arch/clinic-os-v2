# Egyptian VO — examples

## script.json (ad, male energetic)
```json
{"voice": "ar-EG-ShakirNeural", "rate": "+12%", "pitch": "+3Hz", "lines": [
  {"id": "s1", "text": "لسّه بتدوّر في الورق، وزحمة العيادة مش بتخلص؟"},
  {"id": "s2a", "text": "مواعيد!", "pitch": "+5Hz"},
  {"id": "s2b", "text": "روشتات!", "pitch": "+5Hz"},
  {"id": "s2c", "text": "حسابات!", "pitch": "+5Hz"},
  {"id": "s3", "text": "كله بقى في مكان واحد، ومن موبايلك!"},
  {"id": "s4", "text": "يلّا كلينك. ابدأ النهارده!", "pitch": "+5Hz"}]}
```
Measured (ShakirNeural +12%): s1 3.56 s, single words 0.54–0.73 s, s3 2.72 s, s4 2.68 s.

## MSA → Egyptian rewrites
| MSA | Egyptian |
|---|---|
| هل ما زلت تبحث | لسّه بتدوّر |
| الآن | دلوقتي / النهارده |
| لماذا | ليه |
| نريد أن | عايزين |
| سهل جدًا | سهل جدًا / سهلة خالص |
| ابدأ الآن | ابدأ النهارده / يلّا ابدأ |

## Placement in Remotion
```tsx
<Sequence from={VO_AT.s1}><Audio src={staticFile('demo-15s/vo/s1.wav')} /></Sequence>
```
