# Cocoa — the Blender scene behind Cocoa's `render_blender` tool.
#
# One self-contained script: builds a cozy night-time scene around Cocoa the
# mug (wearing her knitted Christmas sweater on the wall behind her), animates
# the camera, renders the frames with Cycles and encodes them to an MP4 with
# Blender's own FFmpeg. No external assets besides the sweater textures in
# ./tex (made from Cocoa's own SVG sweater).
#
#   blender -b --factory-startup -P cocoa_scene.py -- \
#       --out DIR --res 432 768 --samples 8 --frames 20 --fps 24 --camera normal
#
# Progress is written to DIR/status.json after every frame (the Sprite's web
# UI shows it live) and the final report to DIR/report.json.
import bpy
import math
import json
import os
import sys
import time
import argparse
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')


def args_from_cli():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--res', nargs=2, type=int, default=[432, 768])
    ap.add_argument('--samples', type=int, default=8)
    ap.add_argument('--frames', type=int, default=20)
    ap.add_argument('--fps', type=int, default=24)
    ap.add_argument('--camera', choices=['normal', 'slow', 'fast'], default='normal')
    ap.add_argument('--device', default='CPU')
    ap.add_argument('--encode', type=int, default=1)
    ap.add_argument('--still', default='', help='render one frame to this PNG instead of the animation')
    ap.add_argument('--still-frame', type=int, default=-1)
    ap.add_argument('--tag', default='')
    a = ap.parse_args(argv)
    a.out = os.path.abspath(a.out)
    return a


# --------------------------------------------------------------------------- helpers

def rgb(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def principled(name, color, rough=0.5, metallic=0.0, coat=0.0, sheen=0.0, emission=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.08
    if sheen and 'Sheen Weight' in b.inputs:
        b.inputs['Sheen Weight'].default_value = sheen
        b.inputs['Sheen Roughness'].default_value = 0.55
    if emission is not None:
        b.inputs['Emission Color'].default_value = (*emission, 1)
        b.inputs['Emission Strength'].default_value = strength
    if alpha < 1.0:
        b.inputs['Alpha'].default_value = alpha
    return m


def fuzzy(m, strength=0.22, scale=180.0):
    """A little noise bump so knit and ceramic do not look plastic-smooth."""
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 2.0
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = strength
    bump.inputs['Distance'].default_value = 0.008
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def tex_material(name, filename, rough=0.85, sheen=0.5, uv_scale=(1.0, 1.0)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    path = os.path.join(TEX, filename)
    if os.path.exists(path):
        img = bpy.data.images.load(path)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.interpolation = 'Cubic'
        tex.extension = 'EXTEND'
        if uv_scale != (1.0, 1.0):
            mp = nt.nodes.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (uv_scale[0], uv_scale[1], 1.0)
            tc = nt.nodes.new('ShaderNodeTexCoord')
            nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])
            nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
        if 'Sheen Weight' in b.inputs:
            b.inputs['Sheen Weight'].default_value = sheen
            b.inputs['Sheen Roughness'].default_value = 0.5
    else:  # textures not deployed: a decent cranberry fallback
        b.inputs['Base Color'].default_value = (0.42, 0.035, 0.06, 1)
    b.inputs['Roughness'].default_value = rough
    fuzzy(m, 0.35, 220.0)
    return m


def select_only(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def shade(o, angle=35.0):
    try:
        select_only(o)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
    except Exception:
        for p in o.data.polygons:
            p.use_smooth = True


def assign(o, mat):
    o.data.materials.clear()
    o.data.materials.append(mat)


def add_cyl(name, r, depth, loc, mat, rot=(0, 0, 0), verts=72, bevel=0.0, scale=(1, 1, 1), angle=35.0, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    if mat:
        assign(o, mat)
    if bevel:
        m = o.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = 3
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(40)
    if smooth:
        shade(o, angle)
    return o


def add_sphere(name, r, loc, mat, seg=24, rings=16, scale=(1, 1, 1), emission_mat=False):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    assign(o, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def add_torus(name, major, minor, loc, mat, rot=(0, 0, 0), scale=(1, 1, 1), maj_seg=64, min_seg=16, angle=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=maj_seg, minor_segments=min_seg, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    assign(o, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.0, seg=3, smooth=True, angle=40.0, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat:
        assign(o, mat)
    if bevel:
        m = o.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = seg
    if smooth:
        shade(o, angle)
    return o


def mesh_obj(name, verts, faces, mat, uvs=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if uvs is not None:
        layer = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                layer.data[li].uv = uvs[vi]
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    return o


def add_area(name, loc, target, energy, color, size=2.0):
    bpy.ops.object.light_add(type='AREA', location=loc)
    o = bpy.context.object
    o.name = name
    o.data.energy = energy
    o.data.color = color
    o.data.size = size
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


# --------------------------------------------------------------------------- materials

M = {}


def build_materials():
    M['ivory'] = fuzzy(principled('Ivory ceramic', rgb('#f4e3c1'), rough=0.28, coat=0.35), 0.05, 90.0)
    M['dial'] = fuzzy(principled('Cocoa', rgb('#5b2f1d'), rough=0.16, coat=0.5), 0.25, 45.0)
    M['dark'] = principled('Dark chocolate', rgb('#3b1d12'), rough=0.25)
    M['cheek'] = principled('Cheek', rgb('#e78b8b'), rough=0.6)
    M['red'] = fuzzy(principled('Cranberry band', rgb('#b3222b'), rough=0.55, sheen=0.4), 0.15, 140.0)
    M['gold'] = principled('Gold thread', rgb('#e3b341'), rough=0.32, metallic=0.55)
    M['pine'] = fuzzy(principled('Pine', rgb('#1f5c46'), rough=0.8, sheen=0.5), 0.3, 160.0)
    M['marsh'] = fuzzy(principled('Marshmallow', rgb('#fff6e6'), rough=0.82), 0.25, 90.0)
    M['cinnamon'] = fuzzy(principled('Cinnamon bark', rgb('#9a5a2a'), rough=0.85), 0.5, 140.0)
    M['cinnamon_in'] = principled('Cinnamon inner', rgb('#d99a55'), rough=0.8)
    M['cream'] = fuzzy(principled('Coaster cream', rgb('#e9d6b4'), rough=0.9, sheen=0.4), 0.5, 120.0)
    M['wood'] = wood_material()
    M['sweater'] = tex_material('Sweater torso (Cocoa knit)', 'torso_full.png', rough=0.9, sheen=0.6)
    M['sleeve_l'] = tex_material('Sweater sleeve L', 'sleeve_L.png', rough=0.9, sheen=0.6)
    M['sleeve_r'] = tex_material('Sweater sleeve R', 'sleeve_R.png', rough=0.9, sheen=0.6)
    M['rib_pine'] = tex_material('Rib pine', 'rib_pine.png', rough=0.9, sheen=0.5)
    M['rib_cream'] = tex_material('Rib cream', 'rib_cream.png', rough=0.9, sheen=0.5)
    M['backdrop'] = principled('Backdrop', rgb('#2a0a12'), rough=0.95)
    M['white_emit'] = principled('Snow flake', (0.9, 0.95, 1.0), rough=1.0, emission=(0.85, 0.92, 1.0), strength=1.6)
    M['dust'] = principled('Gold dust', (1.0, 0.8, 0.4), rough=1.0, emission=rgb('#ffc46b'), strength=9.0)


def wood_material():
    m = bpy.data.materials.new('Wood')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (0.55, 5.5, 1.0)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 2.4
    noise.inputs['Detail'].default_value = 7.0
    noise.inputs['Roughness'].default_value = 0.62
    noise.inputs['Distortion'].default_value = 0.55
    nt.links.new(mp.outputs['Vector'], noise.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.36
    ramp.color_ramp.elements[0].color = (*rgb('#4a2313'), 1)
    ramp.color_ramp.elements[1].position = 0.68
    ramp.color_ramp.elements[1].color = (*rgb('#a4622f'), 1)
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.42
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = 0.15
    return m


# --------------------------------------------------------------------------- scene parts

def build_world(scene):
    w = bpy.data.worlds.new('Cocoa night')
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.028, 0.008, 0.014, 1)
    bg.inputs[1].default_value = 0.55


def build_room():
    # round wooden table
    add_cyl('Table', 2.7, 0.14, (0, 0.1, -0.07), M['wood'], verts=96, angle=20)
    # cream knit coaster under the mug
    add_cyl('Coaster', 1.0, 0.022, (0, 0, 0.011), M['cream'], verts=96, bevel=0.008)
    add_torus('Coaster piping', 1.0, 0.022, (0, 0, 0.02), M['pine'], maj_seg=96)
    # backdrop
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 3.1, 1.9), rotation=(math.radians(90), 0, 0))
    bd = bpy.context.object
    bd.name = 'Backdrop'
    bd.scale = (16, 12, 1)
    assign(bd, M['backdrop'])


def build_mug():
    # body
    add_cyl('Mug body', 0.5, 0.66, (0, 0, 0.33), M['ivory'], verts=96, bevel=0.045)
    # lip + handle
    add_torus('Mug lip', 0.478, 0.03, (0, 0, 0.665), M['ivory'], maj_seg=96, min_seg=16)
    add_torus('Mug handle', 0.2, 0.062, (0.5, 0.0, 0.36), M['ivory'], rot=(math.radians(90), 0, 0), scale=(1.0, 1.0, 1.18), maj_seg=64, min_seg=16)
    # cocoa + swirl
    add_cyl('Cocoa', 0.456, 0.02, (0, 0, 0.668), M['dial'], verts=96)
    add_torus('Cocoa swirl', 0.22, 0.012, (0.03, 0.02, 0.677), M['cinnamon_in'], maj_seg=48, min_seg=8)
    # marshmallows floating on top
    spots = [(-0.19, -0.12, 0.688, 0.14, 0.13, 0.10, 0.3), (0.12, -0.17, 0.69, 0.15, 0.13, 0.11, -0.4), (0.0, 0.1, 0.70, 0.12, 0.12, 0.09, 0.8)]
    for i, (x, y, z, sx, sy, sz, rz) in enumerate(spots):
        add_box('Marshmallow %d' % i, (sx, sy, sz), (x, y, z), M['marsh'], rot=(0, 0, rz), bevel=0.028, smooth=True)
    # chocolate drizzle on one marshmallow
    add_torus('Drizzle', 0.055, 0.008, (0.12, -0.17, 0.742), M['dial'], rot=(0, 0, 0.2), maj_seg=32, min_seg=6)

    # ---- face on the front (-Y) of the cylinder
    def sxf(u):
        return u * 1.0 / 92.0

    def szf(v):
        return 0.66 - (v + 44.0) * 0.66 / 86.0

    def front_y(x, off=0.0):
        return -math.sqrt(max(0.0001, 0.25 - x * x)) - off

    # eyes
    for sx in (-1, 1):
        x = sxf(14 * sx)
        add_sphere('Eye', 0.040, (x, front_y(x, -0.004), szf(-19)), M['dark'], seg=24, rings=16)
    # cheeks
    for sx in (-1, 1):
        x = sxf(23 * sx)
        add_sphere('Cheek', 0.05, (x, front_y(x, -0.004), szf(-12)), M['cheek'], seg=20, rings=12, scale=(1.0, 0.28, 0.82))
    # smile — a little poly curve with round bevel
    cu = bpy.data.curves.new('Smile', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 0.015
    cu.bevel_resolution = 4
    cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER')
    pts = [(-9, -11), [0, -3], (9, -11)]
    # convert the middle control to a smooth dip using three bezier points
    sp.bezier_points.add(2)
    coords = [(-sxf(9), szf(-11)), (0.0, szf(-3.2)), (sxf(9), szf(-11))]
    for i, bp in enumerate(sp.bezier_points):
        x, z = coords[i]
        bp.co = (x, front_y(x, 0.006), z)
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    smile = bpy.data.objects.new('Smile', cu)
    bpy.context.scene.collection.objects.link(smile)
    cu.materials.append(M['dark'])

    # ---- cranberry band with two gold threads
    add_cyl('Band', 0.504, 0.122, (0, 0, 0.215), M['red'], verts=96, smooth=True)
    add_torus('Band thread top', 0.506, 0.009, (0, 0, 0.276), M['gold'], maj_seg=96, min_seg=8)
    add_torus('Band thread bottom', 0.506, 0.009, (0, 0, 0.154), M['gold'], maj_seg=96, min_seg=8)
    # gold stitches across the band
    for i in range(28):
        a = (i + 0.5) / 28.0 * math.tau
        x = 0.506 * math.sin(a)
        y = -0.506 * math.cos(a)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x * 1.0, y, 0.215), rotation=(0, 0, a))
        d = bpy.context.object
        d.scale = (0.022, 0.012, 0.012)
        assign(d, M['gold'])

    # ---- heart below the band
    hx, hz, hs = 0.0, 0.078, 0.0042
    pts = []
    for i in range(48):
        t = i / 48.0 * math.tau
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((hx + x * hs, front_y(hx + x * hs, 0.008), hz + z * hs * 1.0))
    me = bpy.data.meshes.new('Heart')
    me.from_pydata(pts, [], [list(range(len(pts)))])
    me.update()
    ho = bpy.data.objects.new('Heart', me)
    bpy.context.scene.collection.objects.link(ho)
    me.materials.append(M['red'])
    sol = ho.modifiers.new('thick', 'SOLIDIFY')
    sol.thickness = 0.02
    sol.offset = 1.0


def build_sweater():
    cx, cy = 0.1, 0.62
    W, H = 1.04, 1.58
    z0 = 1.17
    nu, nv = 26, 40
    verts, uvs = [], []
    for j in range(nv + 1):
        v = j / nv
        for i in range(nu + 1):
            u = i / nu
            w = W * (1.0 + 0.05 * math.sin(math.pi * v))
            x = cx + (u - 0.5) * w
            y = cy + 0.30 * math.cos((u - 0.5) * math.pi) + 0.02 * math.sin(v * math.pi * 2)
            z = z0 + v * H
            verts.append((x, y, z))
            uvs.append((u, v))
    faces = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + 1 + (nu + 1), a + (nu + 1)))
    mesh_obj('Sweater torso', verts, faces, M['sweater'], uvs)

    # collar — a chunky rolled neck at the top
    add_torus('Sweater collar', 0.2, 0.062, (cx, cy + 0.2, z0 + H - 0.02), M['rib_pine'], scale=(1.55, 1.0, 0.8), maj_seg=64, min_seg=18)
    # hem — ribbed band
    add_box('Sweater hem', (W * 1.03, 0.12, 0.13), (cx, cy + 0.2, z0 + 0.02), M['rib_pine'], bevel=0.035, smooth=True)
    # sleeves
    for side, sx, mat in (('L', -1, M['sleeve_l']), ('R', 1, M['sleeve_r'])):
        p0 = Vector((cx + sx * 0.47, cy + 0.12, z0 + H - 0.17))
        p1 = Vector((cx + sx * 0.86, cy + 0.14, z0 + H - 0.72))
        p2 = Vector((cx + sx * 0.92, cy + 0.10, z0 + H - 1.38))
        make_sleeve('Sleeve ' + side, p0, p1, p2, mat, sx)
        # cuff
        add_cyl('Cuff ' + side, 0.155, 0.12, (p2.x + sx * 0.015, p2.y, p2.z - 0.04), M['rib_cream'], rot=(0, math.radians(sx * 8), 0), verts=48, bevel=0.02)


def make_sleeve(name, p0, p1, p2, mat, sx, sides=28, stations=26):
    verts, uvs = [], []
    for k in range(stations + 1):
        t = k / stations
        c = p0 * (1 - t) ** 2 + p1 * 2 * (1 - t) * t + p2 * t * t
        tan = (p1 - p0) * 2 * (1 - t) + (p2 - p1) * 2 * t
        tan.normalize()
        # a frame around the tangent
        u = Vector((0, 1, 0))
        n1 = tan.cross(u)
        if n1.length < 1e-4:
            n1 = Vector((1, 0, 0))
        n1.normalize()
        n2 = n1.cross(tan).normalized()
        rad = 0.215 - 0.06 * t
        for i in range(sides + 1):
            a = i / sides * math.tau
            p = c + n1 * (math.cos(a) * rad) + n2 * (math.sin(a) * rad * 0.82)
            verts.append((p.x, p.y, p.z))
            uvs.append((i / sides * 2.0, t * 1.6))
    faces = []
    for k in range(stations):
        for i in range(sides):
            a = k * (sides + 1) + i
            faces.append((a, a + 1, a + 1 + (sides + 1), a + (sides + 1)))
    return mesh_obj(name, verts, faces, mat, uvs)


def build_props():
    # a cinnamon stick resting in the mug, leaning out
    add_cyl('Cinnamon in mug', 0.034, 0.78, (0.24, 0.08, 0.86), M['cinnamon'], rot=(math.radians(18), math.radians(34), 0), verts=24, bevel=0.008)
    # floating props (animated as a group)
    fl = bpy.data.objects.new('Floaters', None)
    bpy.context.scene.collection.objects.link(fl)
    add_cyl('Cinnamon A', 0.036, 0.72, (-0.82, -0.25, 1.02), M['cinnamon'], rot=(math.radians(20), math.radians(-38), math.radians(14)), verts=24, bevel=0.008)
    add_cyl('Cinnamon B', 0.034, 0.62, (0.86, -0.1, 1.32), M['cinnamon'], rot=(math.radians(-25), math.radians(36), math.radians(-22)), verts=24, bevel=0.008)
    add_cyl('Cinnamon C', 0.032, 0.52, (-0.6, 0.45, 1.72), M['cinnamon'], rot=(math.radians(40), math.radians(25), math.radians(35)), verts=24, bevel=0.008)
    for i, (x, y, z, s, rz) in enumerate([(0.62, -0.35, 0.92, 0.13, 0.5), (-0.55, -0.42, 1.42, 0.11, -0.3), (0.78, 0.2, 1.68, 0.1, 0.9)]):
        add_box('Marsh %d' % i, (s, s * 0.95, s * 0.85), (x, y, z), M['marsh'], rot=(0.3, 0.2, rz), bevel=0.025)
    for o in list(bpy.context.scene.collection.objects):
        if o.name.startswith('Cinnamon ') and 'mug' not in o.name:
            o.parent = fl
        if o.name.startswith('Marsh '):
            o.parent = fl
    return fl


def build_lights_and_bokeh():
    add_area('Key warm', (-2.6, -3.2, 3.4), (0, 0, 0.5), 330, (1.0, 0.80, 0.62), size=2.4)
    add_area('Rim gold', (2.1, 1.1, 3.0), (0.1, 0.3, 1.3), 170, (1.0, 0.62, 0.36), size=1.6)
    add_area('Fill cool', (-2.0, 1.6, 1.6), (0, 0.3, 1.0), 70, (0.55, 0.78, 1.0), size=2.4)
    add_area('Front soft', (0.6, -3.6, 2.2), (0, 0, 0.8), 70, (1.0, 0.90, 0.80), size=3.0)

    # warm bokeh fairy lights far behind
    warm = principled('Bokeh warm', (1, 0.7, 0.35), rough=1, emission=rgb('#ffb15e'), strength=15.0)
    pink = principled('Bokeh pink', (1, 0.35, 0.45), rough=1, emission=rgb('#ff5f7a'), strength=11.0)
    pine = principled('Bokeh pine', (0.3, 1, 0.75), rough=1, emission=rgb('#5fe0b0'), strength=8.0)
    spots = [
        (-1.75, 2.2, 2.25, 0.17, warm), (-1.05, 2.6, 2.85, 0.12, pink), (1.95, 2.3, 2.55, 0.19, warm),
        (-1.35, 1.9, 1.62, 0.11, pine), (1.55, 2.6, 1.95, 0.14, pink), (0.25, 2.8, 2.75, 0.13, warm),
        (2.25, 2.7, 1.35, 0.13, warm), (-2.1, 2.6, 1.2, 0.14, pink), (0.85, 2.1, 2.95, 0.1, warm),
        (-0.45, 3.0, 2.05, 0.1, pine), (2.35, 2.0, 2.9, 0.11, warm), (-2.35, 2.2, 2.9, 0.1, pink),
        (-0.5, 2.5, 3.0, 0.08, warm), (1.1, 2.9, 2.3, 0.09, warm),
    ]
    for i, (x, y, z, r, mat) in enumerate(spots):
        add_sphere('Bokeh %d' % i, r, (x, y, z), mat, seg=20, rings=12)


def build_snow_and_dust():
    import random
    rnd = random.Random(7)
    snow = []
    for i in range(60):
        r = rnd.uniform(0.006, 0.013)
        o = add_sphere('Snow %d' % i, r, (0, 0, 0), M['white_emit'], seg=10, rings=6)
        snow.append({
            'o': o,
            'x': rnd.uniform(-1.7, 1.7), 'y': rnd.uniform(-2.6, 1.4), 'z': rnd.uniform(0.2, 3.2),
            'v': rnd.uniform(0.16, 0.42), 'ph': rnd.uniform(0, math.tau), 'amp': rnd.uniform(0.03, 0.1),
        })
    dust = []
    for i in range(26):
        r = rnd.uniform(0.007, 0.013)
        o = add_sphere('Dust %d' % i, r, (0, 0, 0), M['dust'], seg=10, rings=6)
        dust.append({
            'o': o,
            'x': rnd.uniform(-0.95, 0.95), 'y': rnd.uniform(-0.8, 0.4), 'z': rnd.uniform(0.25, 1.75),
            'ph': rnd.uniform(0, math.tau), 'amp': rnd.uniform(0.03, 0.09),
        })
    return snow, dust


# --------------------------------------------------------------------------- camera

CAMERA_MOVES = {
    # (theta0, theta1, radius0, radius1, height0, height1, target0, target1) in radians / metres
    'normal': (-0.36, 0.10, 4.95, 4.45, 2.02, 1.82, 1.30, 1.24),
    'slow': (-0.20, -0.045, 4.80, 4.60, 1.96, 1.86, 1.29, 1.25),
    'fast': (-0.62, 0.30, 5.05, 4.30, 2.10, 1.78, 1.32, 1.22),
}


def ease(t):
    return t * t * (3 - 2 * t)


def place_camera(cam, move, t):
    th0, th1, r0, r1, h0, h1, tz0, tz1 = move
    k = ease(max(0.0, min(1.0, t)))
    th = th0 + (th1 - th0) * k
    r = r0 + (r1 - r0) * k
    h = h0 + (h1 - h0) * k
    tz = tz0 + (tz1 - tz0) * k
    loc = Vector((math.sin(th) * r, -math.cos(th) * r, h))
    target = Vector((0.0, 0.1, tz))
    cam.location = loc
    cam.rotation_euler = (target - loc).to_track_quat('-Z', 'Y').to_euler()


# --------------------------------------------------------------------------- render

def write_json(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(data, f)
    os.replace(tmp, path)


def main():
    a = args_from_cli()
    os.makedirs(a.out, exist_ok=True)
    frames_dir = os.path.join(a.out, 'frames')
    os.makedirs(frames_dir, exist_ok=True)
    status_path = os.path.join(a.out, 'status.json')
    report_path = os.path.join(a.out, 'report.json')
    t_start = time.time()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU' if a.device != 'METAL' else 'GPU'
    if scene.cycles.device == 'GPU':
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
    scene.cycles.samples = a.samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.05
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = 'OPENIMAGEDENOISE'
        scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    except Exception as e:
        print('denoiser note:', e)
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 3
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.use_light_tree = True
    scene.render.use_persistent_data = True
    scene.render.resolution_x, scene.render.resolution_y = a.res
    scene.render.resolution_percentage = 100
    scene.render.fps = a.fps
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.image_settings.compression = 40
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = 'AgX'
        scene.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    scene.view_settings.exposure = 0.05

    build_world(scene)
    build_materials()
    build_room()
    build_mug()
    build_sweater()
    floaters = build_props()
    build_lights_and_bokeh()
    snow, dust = build_snow_and_dust()

    cam_data = bpy.data.cameras.new('Cocoa cam')
    cam_data.lens = 50
    cam_data.sensor_width = 36
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = 1.7
    cam = bpy.data.objects.new('Cocoa cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    focus = bpy.data.objects.new('Focus', None)
    scene.collection.objects.link(focus)
    focus.location = (0.0, -0.1, 0.45)
    cam_data.dof.focus_object = focus
    move = CAMERA_MOVES[a.camera]

    def animate(t, seconds):
        place_camera(cam, move, t)
        for s in snow:
            z = (s['z'] - s['v'] * seconds) % 3.2
            s['o'].location = (s['x'] + s['amp'] * math.sin(seconds * 0.9 + s['ph']), s['y'], 0.15 + z)
        for d in dust:
            d['o'].location = (d['x'] + d['amp'] * math.sin(seconds * 0.6 + d['ph']), d['y'], d['z'] + 0.05 * math.sin(seconds * 0.8 + d['ph'] * 1.7))
        floaters.rotation_euler = (0.03 * math.sin(seconds * 0.5), 0.0, 0.07 * math.sin(seconds * 0.35 + 0.4))
        floaters.location = (0.0, 0.0, 0.045 * math.sin(seconds * 0.9 + 1.1))

    total = max(1, a.frames)
    info = {
        'state': 'rendering',
        'frame': 0,
        'total': total,
        'fps': a.fps,
        'width': a.res[0],
        'height': a.res[1],
        'samples': a.samples,
        'camera': a.camera,
        'engine': 'CYCLES',
        'startedAt': time.time(),
    }
    write_json(status_path, info)

    if a.still:
        f = a.still_frame
        if f < 0:
            f = int(round(total * 0.5))
        animate(f / max(1, total - 1), f / float(a.fps))
        scene.frame_set(f + 1)
        scene.render.filepath = os.path.abspath(a.still)
        bpy.ops.render.render(write_still=True)
        return

    # ---- render the frames one by one so progress is visible on disk
    t_render = time.time()
    for f in range(total):
        animate(f / max(1, total - 1), f / float(a.fps))
        scene.frame_set(f + 1)
        scene.cycles.seed = 11 + f
        scene.render.filepath = os.path.join(frames_dir, 'f_%04d.png' % (f + 1))
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        done = f + 1
        elapsed = time.time() - t_render
        info.update({
            'state': 'rendering',
            'frame': done,
            'total': total,
            'elapsedSec': round(elapsed, 2),
            'secPerFrame': round(elapsed / done, 2),
            'lastFrameSec': round(time.time() - t0, 2),
        })
        write_json(status_path, info)

    render_sec = time.time() - t_render
    info.update({'state': 'encoding', 'frame': total, 'elapsedSec': round(render_sec, 2), 'secPerFrame': round(render_sec / total, 2)})
    write_json(status_path, info)

    # ---- encode with Blender's own FFmpeg (VSE image strip)
    mp4 = os.path.join(a.out, 'cocoa.mp4')
    if a.encode:
        enc = bpy.data.scenes.new('Cocoa encode')
        enc.render.resolution_x, enc.render.resolution_y = a.res
        enc.render.resolution_percentage = 100
        enc.render.fps = a.fps
        enc.frame_start = 1
        enc.frame_end = total
        enc.view_settings.view_transform = 'Standard'
        enc.render.image_settings.file_format = 'FFMPEG'
        enc.render.ffmpeg.format = 'MPEG4'
        enc.render.ffmpeg.codec = 'H264'
        enc.render.ffmpeg.constant_rate_factor = 'HIGH'
        enc.render.ffmpeg.ffmpeg_preset = 'GOOD'
        enc.render.ffmpeg.gopsize = max(1, a.fps // 2)
        enc.render.ffmpeg.audio_codec = 'NONE'
        enc.render.filepath = mp4
        se = enc.sequence_editor_create()
        strip = se.sequences.new_image('frames', os.path.join(frames_dir, 'f_0001.png'), channel=1, frame_start=1)
        for f in range(2, total + 1):
            strip.elements.append('f_%04d.png' % f)
        enc.frame_end = total
        enc.render.use_sequencer = True
        prev_scene = bpy.context.window.scene if bpy.context.window else None
        try:
            if bpy.context.window:
                bpy.context.window.scene = enc
            bpy.ops.render.render(animation=True, scene=enc.name)
        finally:
            if prev_scene and bpy.context.window:
                bpy.context.window.scene = prev_scene

    report = {
        'ok': True,
        'state': 'done',
        'frames': total,
        'fps': a.fps,
        'width': a.res[0],
        'height': a.res[1],
        'samples': a.samples,
        'camera': a.camera,
        'engine': 'Cycles',
        'device': 'CPU' if a.device != 'METAL' else 'GPU (Metal)',
        'renderSec': round(render_sec, 2),
        'totalSec': round(time.time() - t_start, 2),
        'secPerFrame': round(render_sec / total, 2),
        'mp4': mp4 if os.path.exists(mp4) else '',
        'mp4Bytes': os.path.getsize(mp4) if os.path.exists(mp4) else 0,
        'durationSec': round(total / float(a.fps), 2),
        'framesDir': frames_dir,
        'blender': bpy.app.version_string,
        'finishedAt': time.time(),
    }
    write_json(status_path, {'state': 'done', 'frame': total, 'total': total, 'elapsedSec': report['totalSec'], 'secPerFrame': report['secPerFrame']})
    write_json(report_path, report)
    print('COCOA_RENDER_DONE', json.dumps(report))


if __name__ == '__main__':
    main()
