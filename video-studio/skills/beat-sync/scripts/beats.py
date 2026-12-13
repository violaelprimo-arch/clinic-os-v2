"""Beat / downbeat / onset analysis and snapping for any audio file.

Usage: python beats.py <audio> [--fps 30] [--bpm 120] [--grid] [--out beats.json] [--snap 120,240,330]
"""
import argparse, json
import numpy as np
import librosa


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio"); ap.add_argument("--fps", type=float, default=30)
    ap.add_argument("--out"); ap.add_argument("--snap")
    ap.add_argument("--grid", action="store_true", help="replace tracked beats with a fitted steady grid")
    ap.add_argument("--bpm", type=float, help="known/approx tempo: steadies tracking (use it whenever you know it)")
    a = ap.parse_args()
    y, sr = librosa.load(a.audio, sr=22050, mono=True)
    kw = {"start_bpm": a.bpm, "tightness": 400} if a.bpm else {}
    tempo, beat_fr = librosa.beat.beat_track(y=y, sr=sr, hop_length=256, units="frames", **kw)
    beats = librosa.frames_to_time(beat_fr, sr=sr, hop_length=256)
    if len(beats) >= 8:
        # tracker tempo is quantized to analysis frames; a line fit through the beat times gives the true period
        period, t0 = np.polyfit(np.arange(len(beats)), beats, 1)
        tempo = 60 / period
        if a.grid:  # steady grid (for music with a fixed tempo): removes per-beat jitter
            # phase: trackers often lock onto hats/off-beats; pick the offset where kick (low-band) onsets are strongest
            low_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=256, fmax=160, n_mels=8)
            env_t = librosa.times_like(low_env, sr=sr, hop_length=256)
            best, t0_best = -1, t0
            for off in np.linspace(0, period, 48, endpoint=False):
                g = (t0 + off) % period + period * np.arange(int(env_t[-1] / period) + 1)
                score = np.interp(g, env_t, low_env).sum()
                if score > best: best, t0_best = score, (t0 + off) % period
            # onset envelope peaks ~1 hop after the true attack; nudge back and snap tiny offsets to 0
            t0 = max(0.0, t0_best - 256 / sr)
            if t0 < 0.02: t0 = 0.0
            n = int((len(y) / sr - t0) / period) + 1
            beats = t0 + period * np.arange(n)
            beats = beats[beats >= 0]
            beat_fr = librosa.time_to_frames(beats, sr=sr, hop_length=256)
    onsets = librosa.onset.onset_detect(y=y, sr=sr, units="time", backtrack=True)
    # downbeats: pick the beat phase (0-3) with the strongest low-frequency energy
    S = np.abs(librosa.stft(y))
    low = librosa.amplitude_to_db(S[:20].mean(axis=0))
    strength = [np.mean([low[min(f // 2, len(low) - 1)] for f in beat_fr[p::4]]) for p in range(4)] if len(beat_fr) >= 4 else [0]
    phase = int(np.argmax(strength))
    down = beats[phase::4]
    bpm = float(np.atleast_1d(tempo)[0])
    res = {"bpm": round(bpm, 2), "beats": [round(b, 4) for b in beats], "downbeats": [round(b, 4) for b in down],
           "onsets": [round(o, 4) for o in onsets], "fps": a.fps,
           "beat_frames": [int(round(b * a.fps)) for b in beats], "downbeat_frames": [int(round(b * a.fps)) for b in down]}
    print(f"bpm≈{res['bpm']}  beats={len(beats)}  downbeats={len(down)}  onsets={len(onsets)}")
    if a.snap:
        grid = np.array(res["beat_frames"])
        for fr in map(int, a.snap.split(",")):
            n = int(grid[np.argmin(np.abs(grid - fr))]) if len(grid) else fr
            print(f"frame {fr} -> {n} ({n - fr:+d})")
    if a.out:
        open(a.out, "w").write(json.dumps(res))


if __name__ == "__main__":
    main()
