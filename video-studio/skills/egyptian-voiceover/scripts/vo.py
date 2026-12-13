"""Free Egyptian-Arabic voiceover via Edge TTS (no API key, no paid service).

Usage: python scripts/vo.py <script.json> <out_dir> [--voice ar-EG-ShakirNeural]
script.json: {"voice": "...", "rate": "+10%", "pitch": "+2Hz",
              "lines": [{"id": "s1", "text": "...", "rate": "+14%", "pitch": "+4Hz"}]}
Writes <id>.mp3 (+ a loudness-normalized <id>.wav) and timing.json with each line's duration
and word boundaries (seconds), cached by text hash so unchanged lines are never re-synthesized.
Uses $HTTPS_PROXY when set (required in proxied sandboxes).
"""
import argparse, asyncio, hashlib, json, os, subprocess, time
from pathlib import Path
import edge_tts

DEFAULT_VOICE = "ar-EG-ShakirNeural"  # male Egyptian; ar-EG-SalmaNeural = female


async def synth(text, voice, rate, pitch, mp3):
    c = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary",
                             proxy=os.environ.get("HTTPS_PROXY") or None)
    words = []
    with open(mp3, "wb") as f:
        async for ch in c.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"w": ch["text"], "start": ch["offset"] / 1e7,
                              "end": (ch["offset"] + ch["duration"]) / 1e7})
    return words


def duration(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                          "-of", "csv=p=0", str(p)]).decode())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("script"); ap.add_argument("out")
    ap.add_argument("--voice")
    a = ap.parse_args()
    spec = json.loads(Path(a.script).read_text(encoding="utf-8"))
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    cache_f = out / "timing.json"
    old = json.loads(cache_f.read_text()) if cache_f.exists() else {}
    voice = a.voice or spec.get("voice", DEFAULT_VOICE)
    res = {}
    for ln in spec["lines"]:
        rate, pitch = ln.get("rate", spec.get("rate", "+0%")), ln.get("pitch", spec.get("pitch", "+0Hz"))
        key = hashlib.sha1(f"{voice}|{rate}|{pitch}|{ln['text']}".encode()).hexdigest()[:12]
        mp3, wav = out / f"{ln['id']}.mp3", out / f"{ln['id']}.wav"
        if old.get(ln["id"], {}).get("hash") == key and wav.exists():
            res[ln["id"]] = old[ln["id"]]; print("cached", ln["id"]); continue
        for attempt in range(7):  # the free service drops connections now and then
            try:
                words = asyncio.run(synth(ln["text"], voice, rate, pitch, mp3)); break
            except Exception as e:
                if attempt == 6: raise
                print("retry", ln["id"], type(e).__name__); time.sleep(4 + 6 * attempt)
        # trim leading/trailing silence, add light compression + loudness norm for punchy ad read
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp3), "-af",
                        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
                        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
                        "highpass=f=80,acompressor=threshold=-18dB:ratio=3:attack=5:release=80,"
                        "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "48000", "-ac", "2", str(wav)], check=True)
        lead = words[0]["start"] if words else 0
        for w in words:
            w["start"] = round(max(0, w["start"] - lead), 3); w["end"] = round(max(0, w["end"] - lead), 3)
        res[ln["id"]] = {"hash": key, "text": ln["text"], "duration": round(duration(wav), 3), "words": words}
        print("voiced", ln["id"], res[ln["id"]]["duration"], "s")
        cache_f.write_text(json.dumps({**old, **res}, ensure_ascii=False, indent=1), encoding="utf-8")  # save progress
    cache_f.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
