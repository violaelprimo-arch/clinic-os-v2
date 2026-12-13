"""One-image grading check: frame | waveform | vectorscope.

Usage: python scopes.py <video> [--t 3.5] [--out scopes.jpg]
"""
import argparse, subprocess
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("--t", type=float, default=1.0); ap.add_argument("--out")
a = ap.parse_args()
out = a.out or str(Path(a.video).with_suffix(f".scopes_{a.t:g}.jpg"))
vf = ("scale=640:-2,split=3[f][w][v];"
      "[w]waveform=g=green:fl=1:i=0.08,scale=640:360,setsar=1[wf];"
      "[v]format=yuv444p,vectorscope=m=color3:g=green,scale=360:360,setsar=1[vs];"
      "[f]scale=640:360,setsar=1[fr];[fr][wf][vs]hstack=3")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(a.t), "-i", a.video, "-frames:v", "1", "-vf", vf, out], check=True)
print(out)
