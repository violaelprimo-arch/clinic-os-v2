"""Lint Arabic on-screen text before rendering.

Usage: python arabic_check.py <file...> [--fonts public/fonts]
Reads .json/.txt/.md/.tsx/.ts; extracts Arabic runs; reports issues. Exit 1 on errors.
"""
import argparse, re, sys
from pathlib import Path

AR = re.compile(r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿][؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿\s،؟!.٠-٩\d:،؟!]*")
HARAKAT = re.compile(r"[ً-ْ]")
SHADDA = "ّ"
TATWEEL = "ـ"


def glyph_sets(font_dir):
    try:
        from fontTools.ttLib import TTFont
    except ImportError:
        return {}
    out = {}
    for f in sorted(Path(font_dir).glob("*.ttf")):
        out[f.stem] = set(TTFont(f).getBestCmap().keys())
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--fonts")
    a = ap.parse_args()
    fonts = glyph_sets(a.fonts) if a.fonts else {}
    errors = warns = 0
    for fp in a.files:
        text = Path(fp).read_text(encoding="utf-8")
        if re.search(r"letter-?[sS]pacing\s*[:=]\s*['\"]?-?[1-9]", text) and AR.search(text):
            print(f"WARN {fp}: letter-spacing set in a file with Arabic text (breaks joins if applied to Arabic)"); warns += 1
        if re.search(r"split\(['\"]{2}\)|SplitText|chars", text) and AR.search(text):
            print(f"WARN {fp}: per-character splitting detected; animate Arabic by word"); warns += 1
        runs = [r.strip() for r in AR.findall(text) if len(r.strip()) > 1]
        for r in runs:
            issues = []
            west, east = re.search(r"[0-9]", r), re.search(r"[٠-٩]", r)
            if west and east: issues.append("mixed digit systems")
            if re.search(r"[؀-ۿ] ?, ?[؀-ۿ]", r): issues.append("Latin comma inside Arabic (use ،)")
            if re.search(r"[؀-ۿ]\?", r): issues.append("Latin ? (use ؟)")
            if "  " in r: issues.append("double space")
            if TATWEEL * 2 in r: issues.append("repeated tatweel")
            h = HARAKAT.findall(r)
            if h and len([c for c in h if c != SHADDA]) > 0.5 * len(r.split()) and len(r.split()) > 3:
                issues.append(f"heavy tashkeel ({len(h)} marks) — fine for Quran/education, stiff for ads")
            if re.search(r"(?:^|\s)[ب-ي](?:\s[ب-ي]){2,}(?:\s|$)", r):
                issues.append("sequence of isolated letters — possible per-letter split"); errors += 1
            for name, cmap in fonts.items():
                miss = {c for c in r if not c.isspace() and ord(c) not in cmap}
                if miss: issues.append(f"{name} missing glyphs {''.join(sorted(miss))}")
            if issues:
                warns += 1
                print(f"WARN {fp}: «{r[:60]}» -> {'; '.join(issues)}")
        print(f"checked {fp}: {len(runs)} Arabic runs")
    print(f"RESULT: {errors} errors, {warns} warnings")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
