# Arabic typography — snippets

## Word-by-word kinetic line synced to VO
```tsx
<KineticWords text={VO.s1.words.map((w) => w.w).join(' ')} times={VO.s1.words.map((w) => VO_AT.s1 + f(w.start, fps))}
  size={100} style="rise" highlight={{'الورق': '#02CFF3'}} />
```

## Letter-like reveal WITHOUT splitting letters (mask sweep right → left)
```tsx
const p = tween(frame, 0, 20, [0, 100]);
<span dir="rtl" style={{clipPath: `inset(0 0 0 ${100 - p}%)`, fontFamily: 'Alexandria', fontWeight: 900}}>يلّا كلينك</span>
```

## Mixed Arabic + English
`<span dir="rtl">احجز من <bdi>Yalla Clinic</bdi> في ثانية</span>`

## Pillow (thumbnails, MoviePy overlays)
```python
from PIL import Image, ImageDraw, ImageFont
im = Image.new("RGB", (1280, 720), "#07162D"); d = ImageDraw.Draw(im)
d.text((640, 360), "يلّا كلينك", font=ImageFont.truetype("public/fonts/Cairo-900.ttf", 120), fill="white",
       anchor="mm", direction="rtl", language="ar")
```

## Digits
`const toArabicDigits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);`
