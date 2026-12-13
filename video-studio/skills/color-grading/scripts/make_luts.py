"""Generate creative 3D LUTs (.cube, 33^3) for ffmpeg lut3d / Resolve / Premiere.

Usage: python make_luts.py <out_dir> [--tint "#087CF4"] [--size 33]
"""
import argparse
from pathlib import Path
import numpy as np


def smooth_s(x, k):  # monotone contrast S-curve (slope 1+k at mid-grey, ends pinned at 0 and 1), k < 1
    return x - k * np.sin(2 * np.pi * x) / (2 * np.pi)


def luma(r, g, b):
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def sat(r, g, b, s):
    y = luma(r, g, b)
    return y + (r - y) * s, y + (g - y) * s, y + (b - y) * s


LOOKS = {
    "teal_orange": lambda r, g, b, t: (
        lambda y: (r + 0.10 * y - 0.04 * (1 - y), g + 0.02 * y + 0.01 * (1 - y), b - 0.10 * y + 0.08 * (1 - y)))(luma(r, g, b)),
    "warm_film": lambda r, g, b, t: sat(r * 1.06 + 0.02, g * 1.0 + 0.01, b * 0.90 + 0.03, 0.9),
    "cool_tech": lambda r, g, b, t: sat(r * 0.94, g * 1.0 + 0.01, b * 1.08 + 0.02, 0.95),
    "bleach_bypass": lambda r, g, b, t: sat(*(smooth_s(c, 0.5) for c in (r, g, b)), 0.45),
    "brand_tint": lambda r, g, b, t: (
        lambda y: (r * 0.8 + t[0] * 0.2 * (1 - y), g * 0.8 + t[1] * 0.2 * (1 - y), b * 0.8 + t[2] * 0.2 * (1 - y)))(luma(r, g, b)),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out"); ap.add_argument("--tint", default="#087CF4"); ap.add_argument("--size", type=int, default=33)
    a = ap.parse_args()
    tint = [int(a.tint.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    n = a.size
    v = np.linspace(0, 1, n)
    b, g, r = np.meshgrid(v, v, v, indexing="ij")  # .cube order: red fastest
    for name, fn in LOOKS.items():
        R, G, B = fn(r, g, b, tint)
        R, G, B = (smooth_s(np.clip(c, 0, 1), 0.12) for c in (R, G, B))
        data = np.stack([np.clip(R, 0, 1), np.clip(G, 0, 1), np.clip(B, 0, 1)], -1).reshape(-1, 3)
        with open(out / f"{name}.cube", "w") as f:
            f.write(f'TITLE "{name}"\nLUT_3D_SIZE {n}\n')
            np.savetxt(f, data, fmt="%.6f")
        print("wrote", out / f"{name}.cube")


if __name__ == "__main__":
    main()
