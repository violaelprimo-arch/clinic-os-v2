"""Automated video QC — run before every delivery. Cheap: one ffprobe + two ffmpeg passes, no frames sent to Claude.

Usage: python scripts/qc.py <video.mp4> [--expect 1920x1080] [--fps 30] [--lufs -14] [--sheet out.jpg] [--cols 6 --rows 3]
Checks: container/codec (H.264 yuv420p + AAC 48k), resolution, fps, duration, faststart, integrated loudness
(social target -14 LUFS ±1.5, true peak <= -1 dBTP), black frames, frozen frames, silences > 1.5 s.
Writes a contact sheet (default <video>.sheet.jpg) for ONE visual review instead of reading frames.
Exit code 1 when any FAIL.
"""
import argparse, json, re, subprocess, sys
from pathlib import Path


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video"); ap.add_argument("--expect"); ap.add_argument("--fps", type=float)
    ap.add_argument("--lufs", type=float, default=-14.0); ap.add_argument("--sheet")
    ap.add_argument("--cols", type=int, default=6); ap.add_argument("--rows", type=int, default=3)
    a = ap.parse_args()
    v = Path(a.video)
    res, fails = [], 0

    def check(name, ok, detail, warn=False):
        nonlocal fails
        tag = "PASS" if ok else ("WARN" if warn else "FAIL")
        fails += tag == "FAIL"
        res.append(f"[{tag}] {name}: {detail}")

    p = json.loads(run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(v)]).stdout)
    vs = next(s for s in p["streams"] if s["codec_type"] == "video")
    au = next((s for s in p["streams"] if s["codec_type"] == "audio"), None)
    dur = float(p["format"]["duration"])
    num, den = map(int, vs["r_frame_rate"].split("/"))
    fps = num / den
    check("video codec", vs["codec_name"] == "h264" and vs.get("pix_fmt") == "yuv420p", f'{vs["codec_name"]} {vs.get("pix_fmt")} {vs.get("profile")}')
    check("resolution", not a.expect or f'{vs["width"]}x{vs["height"]}' == a.expect, f'{vs["width"]}x{vs["height"]}')
    check("fps", not a.fps or abs(fps - a.fps) < 0.01, f"{fps:g}")
    check("duration", dur > 0, f"{dur:.2f}s, {int(p['format']['bit_rate']) / 1e6:.1f} Mb/s")
    check("audio", bool(au) and au["codec_name"] == "aac", f'{au["codec_name"]} {au["sample_rate"]} Hz {au["channels"]}ch' if au else "missing")
    head = v.read_bytes()[:4096]
    moov, mdat = head.find(b"moov"), head.find(b"mdat")
    check("faststart (moov first)", moov != -1 and (mdat == -1 or moov < mdat), "moov atom at start" if moov != -1 else "moov at end: remux with -movflags +faststart", warn=True)

    if au:
        e = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(v), "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr
        I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1])
        tp = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", e)[-1])
        check("loudness", abs(I - a.lufs) <= 1.5, f"{I} LUFS (target {a.lufs})", warn=True)
        check("true peak", tp <= -1.0, f"{tp} dBTP", warn=True)
        s = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(v), "-af", "silencedetect=n=-45dB:d=1.5", "-f", "null", "-"]).stderr
        sil = re.findall(r"silence_start: ([\d.]+)", s)
        check("no long silences", not sil, f"silence at {sil}" if sil else "none > 1.5 s", warn=True)

    d = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(v), "-vf", "blackdetect=d=0.15:pix_th=0.06,freezedetect=n=0.002:d=0.6", "-an", "-f", "null", "-"]).stderr
    blacks = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", d)
    freezes = re.findall(r"freeze_start: ([\d.]+)", d)
    check("black frames", not blacks, f"{blacks}" if blacks else "none")
    check("frozen frames", not freezes, f"freeze at {freezes}" if freezes else "none", warn=True)

    sheet = Path(a.sheet) if a.sheet else v.with_suffix(".sheet.jpg")
    n = a.cols * a.rows
    run(["ffmpeg", "-v", "error", "-y", "-i", str(v), "-vf",
         f"fps={n / dur:.5f},scale=480:-2,drawtext=text='%{{pts\\:hms}}':x=8:y=8:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.5,tile={a.cols}x{a.rows}:padding=4",
         "-frames:v", "1", str(sheet)])
    res.append(f"[INFO] contact sheet: {sheet}")
    print("\n".join(res))
    print(f"\nRESULT: {'FAIL' if fails else 'PASS'} ({fails} failures)")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
