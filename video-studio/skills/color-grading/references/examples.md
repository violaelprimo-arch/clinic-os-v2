# Grading — examples

```bash
python scripts/make_luts.py library/luts --tint "#087CF4"
ffmpeg -i clip.mp4 -vf "eq=contrast=1.06:saturation=1.05,lut3d=library/luts/teal_orange.cube,format=yuv420p" -c:a copy graded.mp4
# 60 % strength
ffmpeg -i clip.mp4 -filter_complex "split[a][b];[b]lut3d=library/luts/warm_film.cube[g];[a][g]blend=all_opacity=0.6,format=yuv420p" -c:a copy graded.mp4
python scripts/scopes.py graded.mp4 --t 3.5   # frame | waveform | vectorscope
```
Look guide: teal_orange = cinematic people/product; warm_film = lifestyle, food, nostalgic; cool_tech = SaaS/medical; bleach_bypass = gritty/sport; brand_tint = shadows pushed toward the brand colour.
