"""Headless Blender: extruded 3D logo/text with lights + animated camera -> transparent PNG sequence.

blender -b -P blender_logo.py -- --text "YALLA" --out out/blender/logo_ --frames 60
        [--svg logo.svg] [--color "#087CF4"] [--engine CYCLES] [--samples 24] [--res 1920x1080] [--fps 30]
"""
import argparse, math, sys
import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--text", default="LOGO"); ap.add_argument("--svg"); ap.add_argument("--out", default="//logo_")
ap.add_argument("--frames", type=int, default=60); ap.add_argument("--color", default="#087CF4")
ap.add_argument("--engine", default="CYCLES"); ap.add_argument("--samples", type=int, default=24)
ap.add_argument("--res", default="1920x1080"); ap.add_argument("--fps", type=int, default=30)
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
w, h = map(int, a.res.split("x"))
sc.render.resolution_x, sc.render.resolution_y = w, h
sc.render.fps = a.fps
sc.frame_start, sc.frame_end = 1, a.frames
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.filepath = a.out
engines = {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items}
sc.render.engine = a.engine if a.engine in engines else "CYCLES"
if sc.render.engine == "CYCLES":
    sc.cycles.samples = a.samples
    try:  # distro builds (e.g. Ubuntu apt) may lack OpenImageDenoise
        import _cycles
        sc.cycles.use_denoising = bool(getattr(_cycles, "with_openimagedenoise", False))
    except Exception:
        sc.cycles.use_denoising = False
    sc.cycles.device = "CPU"

hexc = a.color.lstrip("#")
rgb = tuple(int(hexc[i:i + 2], 16) / 255 for i in (0, 2, 4))
mat = bpy.data.materials.new("Brand"); mat.use_nodes = True
bsdf = mat.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (*[c ** 2.2 for c in rgb], 1)
bsdf.inputs["Roughness"].default_value = 0.18
bsdf.inputs["Metallic"].default_value = 0.3
if "Coat Weight" in bsdf.inputs:
    bsdf.inputs["Coat Weight"].default_value = 1.0

if a.svg:
    bpy.ops.import_curve.svg(filepath=a.svg)
    objs = [o for o in bpy.context.scene.objects if o.type == "CURVE"]
    for o in objs:
        o.data.extrude = 0.004; o.data.bevel_depth = 0.0008
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); obj = bpy.context.active_object
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS"); obj.location = (0, 0, 0)
    s = 4 / max(obj.dimensions.x, 1e-6); obj.scale = (s, s, s); obj.rotation_euler = (math.radians(90), 0, 0)
else:
    bpy.ops.object.text_add(location=(0, 0, 0)); obj = bpy.context.active_object
    obj.data.body = a.text; obj.data.align_x = "CENTER"; obj.data.align_y = "CENTER"
    obj.data.extrude = 0.18; obj.data.bevel_depth = 0.03; obj.data.bevel_resolution = 4
    obj.rotation_euler = (math.radians(90), 0, 0)
obj.data.materials.append(mat)

# rotation animation (subtle, face stays readable)
obj.rotation_euler.z = math.radians(-25); obj.keyframe_insert("rotation_euler", frame=1)
obj.rotation_euler.z = math.radians(12); obj.keyframe_insert("rotation_euler", frame=a.frames)

def light(name, kind, loc, energy, color=(1, 1, 1), size=3):
    d = bpy.data.lights.new(name, kind); d.energy = energy; d.color = color
    if kind == "AREA": d.size = size
    o = bpy.data.objects.new(name, d); o.location = loc; sc.collection.objects.link(o)
    c = o.constraints.new("TRACK_TO"); c.target = obj; c.track_axis = "TRACK_NEGATIVE_Z"; c.up_axis = "UP_Y"
    return o
key = light("Key", "AREA", (4, -5, 4), 900)
light("Fill", "AREA", (-5, -3, 1), 250, (0.6, 0.85, 1))
light("Rim", "AREA", (0, 5, 3), 1200, (0.3, 0.9, 1))
key.location.x = -4; key.keyframe_insert("location", frame=1)
key.location.x = 4; key.keyframe_insert("location", frame=a.frames)  # moving light = dynamic reflections

cam_d = bpy.data.cameras.new("Cam"); cam_d.lens = 50
cam = bpy.data.objects.new("Cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
tc = cam.constraints.new("TRACK_TO"); tc.target = obj; tc.track_axis = "TRACK_NEGATIVE_Z"; tc.up_axis = "UP_Y"
cam.location = (0, -12, 0.6); cam.keyframe_insert("location", frame=1)
cam.location = (0, -9.5, 0.2); cam.keyframe_insert("location", frame=a.frames)  # dolly-in
for fc in (cam.animation_data.action.fcurves if cam.animation_data and hasattr(cam.animation_data.action, "fcurves") else []):
    for k in fc.keyframe_points: k.interpolation = "BEZIER"
bpy.ops.render.render(animation=True)
print("RENDERED", a.frames, "frames ->", a.out)
