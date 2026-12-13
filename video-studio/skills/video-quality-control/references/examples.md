# QC — example report (studio demo, final master)

```
[PASS] video codec: h264 yuv420p High
[PASS] resolution: 1920x1080      [PASS] fps: 30
[PASS] audio: aac 48000 Hz 2ch    [PASS] faststart
[PASS] loudness: -14.0 LUFS       [PASS] true peak: -1.1 dBTP
[PASS] black frames: none         [PASS] frozen frames: none
```
Issues QC caught during that production (and the fixes):
- raw Remotion render was `yuvj420p` (full range) and +0.7 dBTP → fixed by `export.py master`.
- audio 0.1 s longer than video → `-shortest` in master.
- contact sheet: 3D cross edge-on at 3.3 s; third feature card visible only 0.4 s; notification covering the queue card; square format overflowing → all fixed before delivery.

## Waveform check of the mix (VO/SFX placement at a glance)
`ffmpeg -i final.mp4 -filter_complex "showwavespic=s=1500x260:colors=0x02CFF3,drawgrid=w=100:h=260:c=white@0.25" -frames:v 1 wave.png` (grid = 1 s at 15 s length).
