"""Renders the five built-in waiting-room tracks (public/audio/tv/*.mp3).

Every note is synthesised here, so the music has no third-party licence.
Notes and reverb wrap around the end of the buffer, so each track loops cleanly.
Usage: python3 scripts/generate-tv-music.py public/audio/tv   (needs numpy + ffmpeg)
"""
import subprocess
import sys

import numpy as np

SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/audio/tv'


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


class Track:
    def __init__(self, seconds, seed):
        self.n = int(seconds * SR)
        self.dry = np.zeros((2, self.n))
        self.rng = np.random.default_rng(seed)

    def add(self, start, sound, gain, pan=0.0):
        """Mix a mono (n,) or stereo (2, n) sound at `start` seconds, wrapping at the end."""
        sound = np.atleast_2d(sound)
        idx = (int(start * SR) + np.arange(sound.shape[1])) % self.n
        left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        self.dry[0][idx] += sound[0] * gain * left
        self.dry[1][idx] += sound[-1] * gain * right

    def noise(self, low, high):
        """Circular band-limited stereo noise."""
        f = np.fft.rfftfreq(self.n, 1 / SR)
        shape = 1 / (1 + (low / np.maximum(f, 1)) ** 4) / (1 + (f / high) ** 3)
        out = np.stack([np.fft.irfft(np.fft.rfft(self.rng.standard_normal(self.n)) * shape, self.n) for _ in range(2)])
        return out / np.abs(out).max()

    def render(self, name, wet=0.35, tail=3.2, cutoff=5200):
        t = np.arange(int(tail * 1.6 * SR)) / SR
        f = np.fft.rfftfreq(self.n, 1 / SR)
        tone = 1 / (1 + (f / cutoff) ** 4)
        mix = np.empty_like(self.dry)
        for ch in range(2):
            ir = self.rng.standard_normal(t.size) * np.exp(-6.9 * t / tail) * np.minimum(1, t / 0.03)
            ir_f = np.fft.rfft(ir / np.sqrt((ir ** 2).sum()), self.n) / (1 + (f / 2600) ** 2)
            dry = np.fft.rfft(self.dry[ch])
            mix[ch] = np.fft.irfft((dry * (1 - wet) + dry * ir_f * wet * 1.6) * tone * (f > 28), self.n)
        mix = np.tanh(mix / np.percentile(np.abs(mix), 99.9) * 0.75)
        pcm = (mix.T * 0.72 * 32767).astype('<i2').tobytes()
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-',
                        '-af', 'loudnorm=I=-20:TP=-2:LRA=9', '-ar', str(SR), '-b:a', '96k', f'{OUT}/{name}.mp3'],
                       input=pcm, check=True)


def piano(midi, vel=0.6, length=6.0):
    t = np.arange(int(length * SR)) / SR
    f0, out = hz(midi), np.zeros(int(length * SR))
    for k in range(1, 9):
        fk = f0 * k * np.sqrt(1 + 0.0004 * k * k)
        if fk > 7000:
            break
        amp = (0.55 + 0.35 * vel) ** (k - 1) / k ** 0.7
        decay = np.exp(-t * (0.45 + 0.28 * k) * (f0 / 262) ** 0.5)
        out += amp * decay * (np.sin(2 * np.pi * fk * t) + 0.6 * np.sin(2 * np.pi * fk * 1.0007 * t + 0.8))
    return out * np.minimum(1, t / 0.006) * np.minimum(1, (length - t) / 0.4) * vel


def pluck(midi, vel=0.6, length=4.5):
    t = np.arange(int(length * SR)) / SR
    f0, out = hz(midi), np.zeros(int(length * SR))
    for k in range(1, 14):
        if f0 * k > 6500:
            break
        amp = abs(np.sin(np.pi * k * 0.27)) / k ** 1.35
        out += amp * np.exp(-t * (0.9 + 0.22 * k * k ** 0.4)) * np.sin(2 * np.pi * f0 * k * (1 + 0.00005 * k * k) * t)
    return out * np.minimum(1, t / 0.003) * np.minimum(1, (length - t) / 0.3) * vel * 1.5


def bell(midi, vel=0.6, length=5.0):
    t = np.arange(int(length * SR)) / SR
    f0 = hz(midi)
    out = np.exp(-t * 1.5) * np.sin(2 * np.pi * f0 * t)
    out += 0.28 * np.exp(-t * 2.6) * np.sin(2 * np.pi * f0 * 2.0 * t)
    out += 0.10 * np.exp(-t * 9) * np.sin(2 * np.pi * f0 * 5.4 * t)
    return out * np.minimum(1, t / 0.004) * np.minimum(1, (length - t) / 0.3) * vel


def pad(notes, length, attack=2.4, release=3.2):
    total = length + release
    t = np.arange(int(total * SR)) / SR
    env = np.sin(np.clip(t / attack, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((total - t) / release, 0, 1) * np.pi / 2) ** 2
    out = np.zeros((2, t.size))
    for i, m in enumerate(notes):
        for ch, det in enumerate((0.9985, 1.0015)):
            f0 = hz(m) * det
            vib = 0.6 * np.sin(2 * np.pi * (0.11 + 0.03 * i) * t + ch * 1.7)
            for k in range(1, 6):
                out[ch] += np.sin(2 * np.pi * f0 * k * t + vib + i + k * ch) / k ** 2.1
    return out * env / len(notes)


def walk(rng, scale, pos, step=2):
    return int(np.clip(pos + rng.integers(-step, step + 1), 0, len(scale) - 1))


def soft_piano():
    tr, beat = Track(96, 11), 1.0
    chords = [(48, [60, 64, 67, 71]), (45, [57, 60, 64, 67]), (41, [57, 60, 64, 65]), (43, [55, 59, 62, 69])]
    scale, pos = [67, 69, 72, 74, 76, 79, 81], 3
    for bar in range(24):
        root, ch = chords[bar % 4]
        at = bar * 4 * beat
        tr.add(at, piano(root - 12 if root > 44 else root, 0.42, 7), 0.5, -0.25)
        for i, j in enumerate([0, 1, 2, 3, 2, 1, 2, 3]):
            tr.add(at + i * beat / 2 + tr.rng.normal(0, 0.012), piano(ch[j], 0.3 + 0.08 * tr.rng.random(), 5), 0.34, -0.15 + 0.1 * j)
        if bar % 8 < 6:
            for b in ([0, 1.5, 3] if bar % 2 == 0 else [0.5, 2]):
                pos = walk(tr.rng, scale, pos)
                tr.add(at + b * beat + tr.rng.normal(0, 0.015), piano(scale[pos], 0.46, 6), 0.42, 0.25)
        tr.add(at, pad([n - 12 for n in ch[:3]], 4), 0.2)
    tr.render('soft-piano', wet=0.36)


def warm_breeze():
    tr = Track(96, 23)
    chords = [[50, 57, 62, 66, 69], [47, 54, 62, 66, 73], [43, 50, 59, 62, 66], [45, 52, 57, 61, 64]]
    scale, pos = [74, 76, 78, 81, 83, 86], 2
    for i in range(12):
        ch = chords[i % 4]
        tr.add(i * 8, pad(ch, 7.5, 3.0, 4.0), 0.95)
        tr.add(i * 8, pad([ch[0] - 12], 7, 2.0, 3.5), 0.35)
        for b in (1.0, 3.5, 5.2):
            if tr.rng.random() < 0.75:
                pos = walk(tr.rng, scale, pos)
                tr.add(i * 8 + b + tr.rng.normal(0, 0.1), bell(scale[pos], 0.4), 0.16, tr.rng.uniform(-0.5, 0.5))
    tr.render('warm-breeze', wet=0.45, tail=4.5, cutoff=4200)


def calm_strings():
    beat = 60 / 75
    tr = Track(28 * 4 * beat, 37)
    chords = [(43, [55, 59, 62, 67]), (40, [55, 59, 64, 67]), (48, [55, 60, 64, 67]), (38, [57, 62, 66, 69]),
              (43, [55, 59, 62, 71]), (47, [54, 59, 62, 66]), (45, [57, 60, 64, 67])]
    scale, pos = [67, 69, 71, 74, 76, 79], 2
    for bar in range(28):
        root, ch = chords[bar % 7]
        at = bar * 4 * beat
        tr.add(at, pluck(root, 0.6, 5), 0.5, -0.1)
        tr.add(at + 2 * beat, pluck(root + 7 if root < 45 else root, 0.45, 4), 0.36, -0.1)
        for i, j in enumerate([1, 2, 3, 2, 1, 2, 3]):
            tr.add(at + (i + 1) * beat / 2 + tr.rng.normal(0, 0.008), pluck(ch[j], 0.4 + 0.1 * tr.rng.random()), 0.34, 0.12 * (j - 1))
        if bar % 7 in (1, 2, 4, 5):
            for b in (0, 1.5, 2.5):
                pos = walk(tr.rng, scale, pos)
                tr.add(at + b * beat, pluck(scale[pos], 0.6), 0.36, 0.35)
        tr.add(at, pad([n for n in ch[:3]], 4 * beat), 0.16)
    tr.render('calm-strings', wet=0.28, tail=2.4, cutoff=6500)


def gentle_bells():
    beat = 60 / 66
    tr = Track(24 * 4 * beat, 53)
    chords = [[53, 57, 60, 64], [50, 57, 60, 65], [46, 53, 58, 62], [48, 55, 60, 64]]
    scale, pos = [65, 67, 69, 72, 74, 77, 79, 81], 3
    for bar in range(24):
        ch, at = chords[bar % 4], bar * 4 * beat
        tr.add(at, pad(ch, 4 * beat, 1.8, 2.6), 0.62)
        for b in ([0, 1, 1.5, 2.5, 3] if bar % 2 == 0 else [0, 0.5, 2]):
            pos = walk(tr.rng, scale, pos)
            tr.add(at + b * beat + tr.rng.normal(0, 0.01), bell(scale[pos], 0.45 + 0.1 * tr.rng.random()), 0.3, tr.rng.uniform(-0.35, 0.35))
        tr.add(at, bell(ch[0] + 12, 0.4), 0.22)
    tr.render('gentle-bells', wet=0.4, tail=3.6)


def sea_calm():
    tr = Track(96, 71)
    t = np.arange(tr.n) / tr.n
    surf, hiss = tr.noise(90, 650), tr.noise(700, 3200)
    for ch in range(2):
        swell = (0.5 + 0.5 * np.sin(2 * np.pi * (9 * t + ch * 0.06) + 1.3 * np.sin(2 * np.pi * 2 * t))) ** 2.2
        tr.dry[ch] += surf[ch] * (0.16 + 0.42 * swell) + hiss[ch] * 0.14 * swell ** 1.6
    chords = [[45, 52, 57, 60, 64], [41, 53, 57, 60, 64], [48, 55, 59, 64, 67], [43, 55, 59, 62, 66]]
    scale, pos = [69, 72, 74, 76, 79, 81], 2
    for i in range(12):
        tr.add(i * 8, pad(chords[i % 4], 7.5, 3, 4), 0.5)
        for b in (0.5, 2.5, 4.5):
            pos = walk(tr.rng, scale, pos)
            tr.add(i * 8 + b + tr.rng.normal(0, 0.05), piano(scale[pos], 0.36), 0.2, tr.rng.uniform(-0.3, 0.3))
    tr.render('sea-calm', wet=0.38, tail=4)


for make in (soft_piano, warm_breeze, calm_strings, gentle_bells, sea_calm):
    make()
    print('rendered', make.__name__)
