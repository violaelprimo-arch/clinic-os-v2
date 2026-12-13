"""Render + master Remotion compositions with caching. Run from the Motion Studio root.

  python export.py proxy  <Comp>                      # half-res, fast, for review
  python export.py final  <Comp> [--scale 2] [--fps N] # render (cached) + master -> out/final/<Comp>[ -4K].mp4
  python export.py master <in.mp4> <out.mp4>           # master any file: yuv420p bt709 + -14 LUFS/-1.5 dBTP + faststart
Env: REMOTION_BROWSER=<chrome path> (optional), REMOTION_GL=angle|swangle (default angle on Windows, swangle elsewhere).
"""
import argparse, hashlib, json, os, platform, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path.cwd()
NPX = "npx.cmd" if platform.system() == "Windows" else "npx"


def inputs_hash(comp, extra):
    h = hashlib.sha1(f"{comp}|{extra}".encode())
    for d in ("src", "public", "remotion.config.ts"):
        p = ROOT / d
        files = [p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file())
        for f in files:
            st = f.stat(); h.update(f"{f}|{st.st_size}|{int(st.st_mtime)}".encode())
    return h.hexdigest()[:16]


def render(comp, out, scale=1.0, crf=16, extra=()):
    gl = os.environ.get("REMOTION_GL", "angle" if platform.system() == "Windows" else "swangle")
    cmd = [NPX, "remotion", "render", "src/index.ts", comp, str(out), f"--scale={scale}", f"--crf={crf}", f"--gl={gl}", *extra]
    if os.environ.get("REMOTION_BROWSER"):
        cmd.append(f"--browser-executable={os.environ['REMOTION_BROWSER']}")
    print(">", " ".join(cmd)); subprocess.run(cmd, check=True)


def master(src, dst):
    src, dst = str(src), str(dst)
    probe = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", src, "-af",
                            "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = json.loads(re.findall(r"\{[^{}]+\}", probe)[-1])
    ln = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
          f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    fps = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate",
                                   "-of", "default=nw=1:nk=1", src]).decode().split()[0].strip(",")
    num, den = map(int, fps.split("/")); g = round(2 * num / den)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src,
                    "-vf", "scale=in_range=auto:out_range=tv:out_color_matrix=bt709,format=yuv420p",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-profile:v", "high", "-g", str(g),
                    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
                    "-af", f"{ln},aresample=48000", "-c:a", "aac", "-b:a", "320k", "-ar", "48000",
                    "-shortest", "-movflags", "+faststart", dst], check=True)
    print("mastered ->", dst)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["proxy", "final", "master"]); ap.add_argument("a"); ap.add_argument("b", nargs="?")
    ap.add_argument("--scale", type=float, default=1.0); ap.add_argument("--fps", type=int)
    o = ap.parse_args()
    if o.mode == "master":
        return master(o.a, o.b)
    comp = o.a
    extra = [f"--fps={o.fps}"] if o.fps else []
    if o.mode == "proxy":
        out = ROOT / "out/proxy" / f"{comp}.mp4"; out.parent.mkdir(parents=True, exist_ok=True)
        return render(comp, out, 0.5, 28, extra)
    tag = "-4K" if o.scale >= 2 else ""
    raw = ROOT / "out/.cache" / f"{comp}{tag}.raw.mp4"; raw.parent.mkdir(parents=True, exist_ok=True)
    key = inputs_hash(comp, f"{o.scale}|{o.fps}")
    stamp = raw.with_suffix(".hash")
    if raw.exists() and stamp.exists() and stamp.read_text() == key:
        print("cache hit, skipping render:", comp)
    else:
        render(comp, raw, o.scale, 14, extra); stamp.write_text(key)
    final = ROOT / "out/final" / f"{comp}{tag}.mp4"; final.parent.mkdir(parents=True, exist_ok=True)
    master(raw, final)


if __name__ == "__main__":
    sys.exit(main())
