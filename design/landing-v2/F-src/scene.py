"""ONE AUTOMATION · F
Run with Blender 4.5 in background mode, --factory-startup -P scene.py
Optional arguments after -- are output path, width in pixels and sample count.
"""
from pathlib import Path
from math import sin, cos, pi, radians
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
path = Path(args[0]).resolve() if args else Path(__file__).resolve().with_name('phase.png')
width = int(args[1]) if len(args) > 1 else 2880
samples = int(args[2]) if len(args) > 2 else 160

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'
prefs.refresh_devices()
for dev in prefs.devices:
    dev.use = dev.type == 'OPTIX'
if any(dev.use for dev in prefs.devices):
    scene.cycles.device = 'GPU'
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .035 if samples < 64 else .006
scene.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
scene.cycles.filter_width = 1.28
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 3
scene.cycles.sample_clamp_indirect = 4
scene.render.resolution_x = width
scene.render.resolution_y = round(width * 900 / 1440)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.image_settings.compression = 25
scene.render.film_transparent = False
scene.render.filepath = str(path)
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.view_settings.exposure = -.2
scene.render.use_file_extension = True
scene.unit_settings.system = 'METRIC'

def obj(name, data):
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    return ob

def surface(name, rgb, roughness, spec=.3):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*rgb, 1.0)
    bs.inputs['Roughness'].default_value = roughness
    bs.inputs['Specular IOR Level'].default_value = spec
    return mat

def linear(rgb):
    return tuple(c/3294.6 if c <= 10 else ((c/255+.055)/1.055)**2.4 for c in rgb)

def mesh_object(name, coords, faces, material, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata([v*.01 for v in coords], [], faces)
    data.update()
    data.materials.append(material)
    ob = obj(name, data)
    if bevel:
        mod = ob.modifiers.new('Edge radius','BEVEL')
        mod.width = bevel*.01
        mod.segments = 5
        mod.harden_normals = True
        mod.limit_method = 'ANGLE'
        mod.angle_limit = radians(32)
        norm = ob.modifiers.new('Faces','WEIGHTED_NORMAL')
        norm.keep_sharp = True
    return ob

def light(name, pos, power, size, size_y=None):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = power
    data.shape = 'DISK' if not size_y else 'RECTANGLE'
    data.size = size
    if size_y:
        data.size_y = size_y
    ob = obj(name, data)
    ob.location = pos
    ob.rotation_euler = (-ob.location).to_track_quat('-Z','Y').to_euler()
    return ob

world = scene.world = bpy.data.worlds.new('Soft box')
world.use_nodes = True
world.node_tree.nodes.get('Background').inputs[0].default_value = (.97,.985,1,1)
world.node_tree.nodes.get('Background').inputs[1].default_value = .71
light('North',(-8, 12, 21),2050, 11)
light('Fill',(12, -2, 15),1200, 10, 16)

cam = obj('Front', bpy.data.cameras.new('Front'))
scene.camera = cam
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 14.4
cam.location = (0, 0, 26)

paper = surface('Porcelain white',(.875,.887,.894),.52,.2)
ivory = surface('White enamel',(.795,.816,.83),.36,.33)
teal = surface('ONE teal',linear((0,98,130)),.33,.29)
bpy.ops.mesh.primitive_plane_add(size=120)
floor = bpy.context.object
floor.name = 'Field'
floor.data.materials.append(paper)

# The same divisions drive the markers, the enamel vanes and the active span.
# One seven-day group is in teal. Advancing phase through 2*pi gives a full loop.
group = 7
N = 24 * group
step = 2*pi / N
current = group
phase = 0.0

def basis(i):
    a = i * step + phase
    return a, Vector((cos(a),sin(a),0)), Vector((-sin(a),cos(a),0))


def profile(length, high, rounding):
    for x,y,r,a in [(0,0,1,180),(length,0,1,270),(length,high,rounding,0),(0,high,rounding,90)]:
        xc, yc = (r if x==0 else x-r), (r if y==0 else y-r)
        for k in range(13):
            phi = radians(a + k*90/12)
            yield xc + r*cos(phi), yc + r*sin(phi)

def vane(i):
    a, u, v = basis(i)
    z = Vector((0,0,1))
    start = 552
    length = 365
    high = 68 + 17*cos(2*a-1.0)
    sweep = radians(25)
    lean = 1.32 + .32*cos(2*a-1.5)
    thickness = 6.5
    rounding = 10
    x = u*cos(sweep) + v*sin(sweep)
    y = -u*sin(sweep) + v*cos(sweep)
    base = u*start - y*lean*high
    points = []
    for d,h in profile(length,high,rounding):
        p = base + x*d + y*lean*h + z*h
        points.extend((p-y*thickness/2, p+y*thickness/2))
    n = len(points)
    faces = [list(range(0,n,2)),list(range(n-1,0,-2))]
    for k in range(0,n,2):
        faces.append((k,k+1,(k+3)%n,(k+2)%n))
    return mesh_object('Index %03d' % i, points, faces,
                       teal if abs(i - current) <= group//2 else ivory, 1.3)

for i in range(N):
    vane(i)

# The outermost tick is just clear of the frame at 1440 x 900.
ink = surface('Scale', (.50, .53, .55),.6)
tip = 507.25
for j in range(N):
    a, u, v = basis(j)
    major = (j % group == 0)
    size = 14 if major else 6
    half = .85 if major else .6
    active = j == current
    if active:
        size = 20
        half = 1.5
    c = u*tip + Vector((0,0,.12))
    corners = (c-v*half, c+v*half, c-u*size+v*half, c-u*size-v*half)
    mesh_object('Mark %03d' % j, corners, [(0,1,2,3)], teal if active else ink)

points = []
for k in range(65):
    a, u, v = basis(current + group*(k/64 - .5))
    for r in (tip+14, tip+16.5):
        points.append(u*r + Vector((0,0,.12)))
faces = [(k, k+1,k+3,k+2) for k in range(0,128,2)]
mesh_object('Current week', points, faces, teal)
bpy.ops.render.render(write_still=True)
