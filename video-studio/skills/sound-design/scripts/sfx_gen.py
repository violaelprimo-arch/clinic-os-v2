"""Procedurally synthesize a royalty-free SFX + music library (we own every sample).

Usage: python scripts/sfx_gen.py [out_dir=library/sfx] [--bpm 120 --bars 8]
Produces 48 kHz WAVs: whoosh, whoosh_short, impact, sub_boom, riser, reverse_riser,
click, pop, tick, shimmer, glitch, swipe, ding, and music_bed_<bpm>.wav + beats json.
"""
import json, sys, argparse
from pathlib import Path
import numpy as np
import soundfile as sf

SR = 48000
rng = np.random.default_rng(7)


def t(d):
    return np.arange(int(SR * d)) / SR


def env(n, a=0.005, r=0.2, curve=3.0):
    x = np.ones(n)
    na, nr = int(SR * a), min(int(SR * r), n)
    if na:
        x[:na] = np.linspace(0, 1, na)
    if nr:
        x[-nr:] *= np.linspace(1, 0, nr) ** curve
    return x


def lp(x, cutoff):
    """One-pole low-pass; cutoff may be an array (sweeps)."""
    cutoff = np.broadcast_to(cutoff, x.shape)
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a[i]) * x[i] + a[i] * acc
        y[i] = acc
    return y


def norm(x, peak=0.89):
    m = np.max(np.abs(x)) or 1
    return x / m * peak


def stereo(x, width=0.0):
    d = int(SR * 0.012 * width)
    r = np.concatenate([np.zeros(d), x])[: len(x)] if d else x
    return np.stack([x, r], 1)


def whoosh(d=0.9):
    n = rng.standard_normal(int(SR * d))
    tt = t(d)
    sweep = 300 + 5000 * np.sin(np.pi * tt / d) ** 2
    x = lp(n, sweep) - lp(n, sweep * 0.25)
    return norm(x * np.sin(np.pi * tt / d) ** 1.5)


def impact():
    tt = t(1.6)
    body = np.sin(2 * np.pi * (55 * tt + 40 * (1 - np.exp(-tt * 18)) / 18)) * np.exp(-tt * 3.5)
    crack = lp(rng.standard_normal(len(tt)), 3500) * np.exp(-tt * 40)
    return norm(np.tanh(1.8 * (body + 0.6 * crack)))


def sub_boom():
    tt = t(2.2)
    f = 38 + 60 * np.exp(-tt * 9)
    return norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.8))


def riser(d=2.0):
    tt = t(d)
    f = 200 * (8 ** (tt / d))
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.35
    noise = lp(rng.standard_normal(len(tt)), 400 + 7000 * (tt / d) ** 2)
    return norm((tone + noise) * (tt / d) ** 2)


def click():
    tt = t(0.06)
    return norm(np.sin(2 * np.pi * 2400 * tt) * np.exp(-tt * 140))


def pop():
    tt = t(0.18)
    f = 900 * np.exp(-tt * 18) + 250
    return norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 28))


def tick():
    tt = t(0.03)
    return norm(lp(rng.standard_normal(len(tt)), 6000) * np.exp(-tt * 300)) * 0.7


def shimmer():
    tt = t(1.8)
    x = sum(np.sin(2 * np.pi * f * tt + p) / (i + 1) for i, (f, p) in
            enumerate(zip([1568, 2093, 2637, 3136, 4186], rng.uniform(0, 6, 5))))
    trem = 0.6 + 0.4 * np.sin(2 * np.pi * 9 * tt)
    return norm(x * trem * env(len(tt), 0.02, 1.4))


def glitch():
    tt = t(0.35)
    sq = np.sign(np.sin(2 * np.pi * rng.choice([180, 360, 720, 1440], len(tt) // 800 + 1).repeat(800)[: len(tt)] * tt))
    gate = (rng.random(len(tt) // 600 + 1) > 0.35).repeat(600)[: len(tt)]
    return norm(sq * gate * env(len(tt), 0.001, 0.05)) * 0.6


def ding():
    tt = t(1.4)
    x = np.sin(2 * np.pi * 1320 * tt) + 0.4 * np.sin(2 * np.pi * 2640 * tt) + 0.2 * np.sin(2 * np.pi * 3960 * tt)
    return norm(x * np.exp(-tt * 3.2))


def music(bpm=120, bars=8):
    """Driving trailer/promo bed: kick, clap, hats, sub bass, pad. Returns audio + beat times."""
    beat = 60 / bpm
    total = bars * 4 * beat
    out = np.zeros(int(SR * total) + SR)
    def add(sig, at, g=1.0):
        i = int(at * SR); out[i:i + len(sig)] += g * sig[: len(out) - i]
    kt = t(0.45)
    kick = np.sin(2 * np.pi * np.cumsum(45 + 140 * np.exp(-kt * 30)) / SR) * np.exp(-kt * 7)
    ct = t(0.25)
    clap = lp(rng.standard_normal(len(ct)), 2500) * np.exp(-ct * 22)
    ht = t(0.05)
    hat = (rng.standard_normal(len(ht)) - lp(rng.standard_normal(len(ht)), 6000)) * np.exp(-ht * 90)
    roots = [55.0, 55.0, 43.65, 49.0]  # A A F G
    beats = []
    for b in range(bars * 4):
        at = b * beat
        beats.append(round(at, 4))
        add(kick, at, 0.9)
        if b % 2 == 1:
            add(clap, at, 0.35)
        add(hat, at + beat / 2, 0.18)
        root = roots[(b // 4) % 4]
        bt = t(beat * 0.95)
        bass = np.tanh(2 * np.sin(2 * np.pi * root * bt)) * env(len(bt), 0.01, 0.2)
        add(bass, at + 0.02, 0.32)
    for bar in range(bars):
        root = roots[bar % 4] * 4
        pt = t(4 * beat)
        pad = sum(np.sin(2 * np.pi * root * r * pt) for r in (1, 1.26, 1.5, 2.0))
        add(pad * env(len(pt), 0.4, 0.8, 1.0), bar * 4 * beat, 0.05)
    out = np.tanh(out * 1.1)
    return norm(out[: int(SR * total)], 0.8), beats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", nargs="?", default="library/sfx")
    ap.add_argument("--bpm", type=int, default=120)
    ap.add_argument("--bars", type=int, default=8)
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    fx = dict(whoosh=whoosh(), whoosh_short=whoosh(0.4), impact=impact(), sub_boom=sub_boom(),
              riser=riser(), reverse_riser=riser(1.2)[::-1].copy(), click=click(), pop=pop(),
              tick=tick(), shimmer=shimmer(), glitch=glitch(), swipe=whoosh(0.25), ding=ding())
    for k, v in fx.items():
        sf.write(out / f"{k}.wav", stereo(v, 0.5), SR, subtype="PCM_16")
    m, beats = music(a.bpm, a.bars)
    sf.write(out / f"music_bed_{a.bpm}.wav", stereo(m, 1.0), SR, subtype="PCM_16")
    (out / f"music_bed_{a.bpm}.beats.json").write_text(json.dumps({"bpm": a.bpm, "beats": beats}))
    (out / "LICENSE.txt").write_text("All files here were synthesized by scripts/sfx_gen.py. "
                                     "Owned by the studio; free for commercial use.\n")
    print("wrote", len(fx) + 1, "files to", out)


if __name__ == "__main__":
    main()
