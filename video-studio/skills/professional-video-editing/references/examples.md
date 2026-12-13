# Editing & export — examples

```bash
python scripts/export.py proxy Demo15s-Landscape                 # out/proxy, half-res
python scripts/export.py final Demo15s-Landscape                 # render (cached) + master
python scripts/export.py final Demo15s-Landscape --scale 2       # 4K 3840x2160
python scripts/export.py master in.mp4 out.mp4                   # master any file
```
Measured in the studio test (CPU-only, 4 threads, swangle): 15 s 1080p30 ad with 3D + motion blur ≈ 4.5 min render; cache hit skips the render entirely.

## Footage assembly (ffmpeg concat with re-encode to a common spec)
```bash
ffmpeg -i a.mp4 -i b.mp4 -filter_complex "[0:v]scale=1920:1080,fps=30,setsar=1[v0];[1:v]scale=1920:1080,fps=30,setsar=1[v1];[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]" -map "[v]" -map "[a]" edit.mp4
```
## J-cut in Remotion
Start the next scene's `<Audio>` Sequence 6 f before its visual Sequence.
