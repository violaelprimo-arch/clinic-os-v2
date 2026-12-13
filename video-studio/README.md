# Motion Studio — استوديو إنتاج الفيديو والموشن جرافيك

استوديو متكامل يعمل مع Claude Code لإنتاج الإعلانات والموشن جرافيك والمونتاج، بالعربي أولًا (RTL).
المحركات: Remotion 4 · HyperFrames · Blender · Manim · FFmpeg. الأصوات والموسيقى مُولّدة محليًا وملكك بالكامل.

## التثبيت على Windows
```powershell
cd <مسار video-studio>
powershell -ExecutionPolicy Bypass -File .\install-windows.ps1
```
السكريبت يفحص الجهاز (المعالج، الرام، كارت الشاشة، المساحة) أولًا، ولا يحدّث أي أداة موجودة. يثبّت Node LTS وPython 3.12 وFFmpeg وBlender (عبر winget)، ثم حزم npm بالإصدارات المثبتة في `package-lock.json`، ثم بيئة Python معزولة `.venv`، والخطوط العربية، والـ Skills في `%USERPROFILE%\.claude\skills`.
خيارات: `-SkipBlender` `-SkipManim` `-SkipWhisperModel` `-SkillsOnly`.

## الاستخدام
اطلب من Claude Code داخل هذا المجلد مثلًا: «اعمل إعلان 15 ثانية لمنتج كذا بفويس أوفر مصري». يبدأ بـ Skill اسمها `storyboard-director` ويمشي على 12 مرحلة، ويحمّل Skill واحدة فقط لكل مرحلة.

| الأمر | الوظيفة |
|---|---|
| `npm run studio` | معاينة محلية على http://localhost:3000 |
| `python skills/professional-video-editing/scripts/export.py proxy <Comp>` | نسخة معاينة سريعة بنصف الدقة |
| `python skills/professional-video-editing/scripts/export.py final <Comp> [--scale 2]` | رندر نهائي مع ماستر، و4K مع `--scale 2` |
| `python skills/video-quality-control/scripts/qc.py <mp4>` | فحص الجودة وعمل Contact Sheet |
| `python skills/egyptian-voiceover/scripts/vo.py <script.json> <out>` | فويس أوفر مصري مجاني |
| `python skills/sound-design/scripts/sfx_gen.py public/sfx --bpm 120` | توليد مؤثرات صوتية وموسيقى |

على Windows شغّل Python كده: `.venv\Scripts\python`.

## المحتويات
- `skills/`: الـ 14 Skill الخاصة بالاستوديو، و`skills-lock.json` فيه الـ Skills الخارجية مثبّتة على الـ commits اللي اتراجعت.
- `src/lib/`: المكتبة القابلة لإعادة الاستخدام: الحركات والـ springs، والمؤثرات (جزيئات، Grain، Vignette، كاميرا، Light Sweep، Flash، Shockwave)، والتايبوجرافي العربي، والانتقالات (zoomBlur، glitch، lightLeak، whipPush)، و12 أيقونة، ومشهد Three.js.
- `public/fonts/`: Cairo، وAlexandria، وTajawal، وIBM Plex Sans Arabic، وChanga (كلها بترخيص OFL).
- `public/sfx/`: 13 مؤثر صوتي وموسيقى 120 BPM مع ملف الإيقاعات، مولّدين برمجيًا ومرخّصين لك تجاريًا.
- `library/luts/`: 5 LUTs للتلوين.
- `src/projects/demo15s/`: الإعلان التجريبي.
- `examples/`: مثال HyperFrames بنص عربي.

## الخصوصية والتكلفة
لا يُستخدم أي API مدفوع. Edge TTS مجاني، لكنه يحتاج اتصالًا بـ `speech.platform.bing.com`. تتبّع الاستخدام (Telemetry) في HyperFrames مقفول.
