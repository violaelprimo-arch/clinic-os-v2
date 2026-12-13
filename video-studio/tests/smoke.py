"""Smoke test for the Python media stack. python tests/smoke.py -> prints PASS/FAIL per library."""
import importlib, subprocess, sys, tempfile, os
import numpy as np
ok = True
def t(name, fn):
    global ok
    try: print(f"PASS {name}: {fn()}")
    except Exception as e: ok = False; print(f"FAIL {name}: {type(e).__name__}: {e}")
tmp = tempfile.mkdtemp()
def moviepy_t():
    from moviepy import ColorClip, AudioClip
    import moviepy
    c = ColorClip((320, 180), color=(8, 124, 244), duration=1).with_audio(AudioClip(lambda t: np.sin(440 * 2 * np.pi * t), duration=1, fps=44100))
    p = os.path.join(tmp, "m.mp4"); c.write_videofile(p, fps=24, logger=None); return f"{moviepy.__version__} wrote {os.path.getsize(p)} B"
def cv2_t():
    import cv2
    cap = cv2.VideoCapture(os.path.join(tmp, "m.mp4")); n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); ok_, fr = cap.read()
    return f"{cv2.__version__} frames={n} mean={fr.mean():.0f}"
def pydub_t():
    from pydub import AudioSegment
    from pydub.generators import Sine
    s = Sine(440).to_audio_segment(500).fade_out(100); return f"{len(s)} ms, dBFS {s.dBFS:.1f}"
def librosa_t():
    import librosa
    y = librosa.tone(440, sr=22050, duration=1); f0 = librosa.yin(y, fmin=200, fmax=800, sr=22050)
    return f"{librosa.__version__} pitch≈{np.median(f0):.0f} Hz"
def pillow_ar_t():
    from PIL import Image, ImageDraw, ImageFont, features
    im = Image.new("RGB", (600, 120), "#07162D"); d = ImageDraw.Draw(im)
    font = ImageFont.truetype("public/fonts/Cairo-700.ttf", 64)
    d.text((300, 60), "يلّا كلينك", font=font, fill="white", anchor="mm", direction="rtl", language="ar")
    im.save(os.path.join(tmp, "ar.png")); return f"raqm={features.check('raqm')}"
def fw_t():
    import faster_whisper; return f"{faster_whisper.__version__} (model download needs huggingface.co)"
def edge_t():
    import edge_tts; return edge_tts.__version__
def manim_t():
    import manim; return manim.__version__
for n, f in [("moviepy", moviepy_t), ("opencv", cv2_t), ("pydub", pydub_t), ("librosa", librosa_t), ("pillow-arabic", pillow_ar_t),
             ("faster-whisper import", fw_t), ("edge-tts import", edge_t), ("manim import", manim_t)]:
    t(n, f)
sys.exit(0 if ok else 1)
