"""Still life for ONE AUTOMATION. Blender 4.5 / Cycles.
blender -b --factory-startup -P scene.py
Optional quick proof: append -- 50 12 (percentage, samples).
"""
import bpy
import sys
from pathlib import Path
from math import pi, sin, cos, radians
from mathutils import Vector

OUT = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
percent = int(args[0]) if args else 100
samples = int(args[1]) if len(args) > 1 else 256
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'
prefs.refresh_devices()
for device in prefs.devices:
    device.use = device.type == 'OPTIX'
scene.cycles.device = 'GPU' if any(d.use for d in prefs.devices) else 'CPU'
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.cycles.denoiser = 'OPENIMAGEDENOISE'
scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.005
scene.cycles.adaptive_min_samples = 32
scene.cycles.max_bounces = 7
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 5
scene.cycles.sample_clamp_indirect = 4
scene.cycles.seed = 32
scene.render.resolution_x = 2880
scene.render.resolution_y = 1800
scene.render.resolution_percentage = percent
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.filepath = str(OUT / 'module.png')
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = 0.15
scene.unit_settings.scale_length = 0.01

# Units are centimetres. The directional finish is generated in the local
# coordinates of each workpiece, so the grain remains fixed during rotation.
def finish(name, rgb, metal, rough, pattern='', amount=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    nodes, link = tree.nodes, tree.links.new
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if not pattern:
        return m
    def node(kind, x, y):
        n = nodes.new('ShaderNode'+kind)
        n.location = (x, y)
        return n
    obj = node('TexCoord', -1430, 230).outputs['Object']
    if pattern == 'lathe':
        tangent = node('Tangent', -250, -450)
        tangent.direction_type = 'RADIAL'
        tangent.axis = 'Z'
        link(tangent.outputs[0], shader.inputs['Tangent'])
        shader.inputs['Anisotropic'].default_value = .63
        xy = node('VectorMath', -1240, 250)
        xy.operation = 'MULTIPLY'
        link(obj, xy.inputs[0])
        xy.inputs[1].default_value = (1,1,0)
        radius = node('VectorMath', -1050, 250)
        radius.operation = 'LENGTH'
        link(xy.outputs[0], radius.inputs[0])
        xyz = node('SeparateXYZ', -1080, 10)
        link(obj, xyz.inputs[0])
        factor = node('CombineXYZ', -870, 140)
        link(radius.outputs['Value'], factor.inputs['X'])
        link(xyz.outputs['Z'], factor.inputs['Y'])
        coords = factor.outputs[0]
        freq = 76
    elif pattern == 'brush':
        v = node('VectorMath', -1000, 0)
        v.operation = 'MULTIPLY'
        link(obj, v.inputs[0])
        v.inputs[1].default_value = (.011, 1, 1)
        coords = v.outputs[0]
        freq = 84
    else:
        coords, freq = obj, 195
    grain = node('TexNoise', -660, 150)
    link(coords, grain.inputs['Vector'])
    grain.inputs['Scale'].default_value = freq
    grain.inputs['Detail'].default_value = 2.1
    grain.inputs['Roughness'].default_value = .56
    span = node('MapRange', -405, 210)
    link(grain.outputs['Fac'], span.inputs['Value'])
    span.inputs['To Min'].default_value = rough - .13*amount
    span.inputs['To Max'].default_value = rough + .13*amount
    link(span.outputs[0], shader.inputs['Roughness'])
    bump = node('Bump', -290, -175)
    bump.inputs['Strength'].default_value = .16 * amount
    bump.inputs['Distance'].default_value = .005 if pattern != 'blast' else .0025
    link(grain.outputs['Fac'], bump.inputs['Height'])
    link(bump.outputs[0], shader.inputs['Normal'])
    return m

plate = finish('6061 • face cut', (.675,.698,.721), .956,.261,'lathe',1.00)
bright = finish('Diamond cut edges', (.80,.82,.84), .98,.164,'lathe',.3)
silver = finish('Satin aluminium', (.62,.65,.685), .89,.32,'brush',.62)
casting = finish('Fine blasted casting', (.51,.54,.565), .79,.36,'blast',1.)
steel = finish('Bearing steel', (.43,.462,.495), .96,.235,'lathe',.6)
black = finish('Black oxide steel', (.051,.058,.067), .77,.32,'blast',.58)
boltmat = finish('Socket cap • tempered', (.115,.129,.14), .94,.32,'lathe',.74)
dark = finish('Seal', (.014,.017,.021), .14,.56)
accent = finish('Matte anodized • #006282', (.0,.12214,.22323), .73,.54,'blast',1.2)
table = finish('Seamless paper', (.861,.877,.892), 0,.84)
tau = 2*pi
rot = radians(-12)
def link_obj(name, data):
    o = bpy.data.objects.new(name, data)
    scene.collection.objects.link(o)
    return o

def mesh(name, verts, faces, mat=None):
    m = bpy.data.meshes.new(name)
    m.from_pydata(verts, [], faces)
    m.update()
    if mat:
        m.materials.append(mat)
    return link_obj(name, m)

def smooth(o, bevel=.0, segments=3, angle=31):
    data = o.data
    data.shade_smooth()
    data.set_sharp_from_angle(angle=radians(angle))
    if bevel:
        b = o.modifiers.new('Edge break', 'BEVEL')
        b.width = bevel
        b.affect = 'EDGES'
        b.limit_method = 'ANGLE'
        b.angle_limit = radians(angle)
        b.segments = segments
        b.harden_normals = True
        b.use_clamp_overlap = False
    n = o.modifiers.new('Face normals','WEIGHTED_NORMAL')
    n.keep_sharp = True
    n.weight = 50
    return o

def mount(o):
    o.rotation_euler[2] = rot
    return o

# A closed radial section ordered up the exterior and back down the bore.
def turn(name, section, mat, count=512, pos=(0,0,0), cuts=None):
    verts = [(r*cos(i*tau/count),r*sin(i*tau/count),z) for r,z in section for i in range(count)]
    faces = []
    for k in range(len(section)):
        a, b = count*k, count*((k+1)%len(section))
        for i in range(count):
            j = (i+1)%count
            faces.append((a+i,a+j,b+j,b+i))
    o = mesh(name, verts, faces, mat)
    o.location = pos
    if cuts:
        for idx, (material, spans) in enumerate(cuts,1):
            o.data.materials.append(material)
            for s in spans:
                for i in range(count):
                    o.data.polygons[s*count+i].material_index = idx
    return o

def collar(name, inner, outer, z0, z1, mat, ch=.012, count=512, pos=(0,0,0)):
    return smooth(turn(name, [(outer,z0),(outer,z1),(inner,z1),(inner,z0)], mat, count, pos), ch)

def blank(name, w, d, r, z0, z1, mat, x=0, y=0):
    # Larger radii on the two back corners of the motor housing.
    rear = r + 1.05
    corners = [(w/2-rear,d/2-rear,rear),(-w/2+rear,d/2-rear,rear),
               (-w/2+r,-d/2+r,r),(w/2-r,-d/2+r,r)]
    rim = []
    for k,(cx,cy,radius) in enumerate(corners):
        for j in range(21):
            t = (k+j/20)*pi/2
            rim.append((cx+radius*cos(t),cy+radius*sin(t)))
    n = len(rim)
    verts = [(x+u,y+v,z) for z in [z0,z1] for u,v in rim]
    faces = [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    faces.extend([tuple(reversed(range(n))),tuple(range(n,2*n))])
    return mesh(name,verts,faces,mat)

def bores(obj, tools, count=80):
    verts, faces = [], []
    for x,y,steps in tools:
        start = len(verts)
        for r,z in steps:
            for i in range(count):
                a = (i+.317)*tau/count
                verts.append((x+r*cos(a), y+r*sin(a), z))
        end = len(verts)-count
        for a in range(start,end,count):
            for i in range(count):
                j = (i+1)%count
                faces.append((a+i,a+j,a+count+j,a+count+i))
        faces.extend([tuple(reversed(range(start,start+count))),tuple(range(end,end+count))])
    tool = mesh('Boring tool',verts,faces)
    b = obj.modifiers.new('Counterbores','BOOLEAN')
    b.operation = 'DIFFERENCE'
    b.solver = 'EXACT'
    b.object = tool
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=b.name)
    bpy.data.objects.remove(tool,do_unlink=True)
    return obj

# Socket fasteners. The six flats are recessed, with a small lead-in and
# a blind floor inside each socket. Local Z = top of the head.
def fastener(x, y, z, scale, angle, mat=boltmat):
    n = 96
    paths = [(.24,-.21,0),(.24,-.029,0),(.224,-.006,0),(.211,0,0),(.131,0,0),
             (.115,-.001,1),(.106,-.013,1),(.106,-.115,1),(.098,-.122,1)]
    verts, faces = [], []
    for r,h,hexagon in paths:
        for i in range(n):
            t = tau*i/n
            rad = r*(cos(pi/6)/cos(t%(pi/3)-pi/6) if hexagon else 1.)
            verts.append((rad*cos(t), rad*sin(t), h))
    for k in range(len(paths)-1):
        a = k*n
        for i in range(n):
            j = (i+1)%n
            faces.append((a+i,a+j,a+n+j,a+n+i))
    faces.append(tuple(range(len(verts)-n,len(verts))))
    cap = mesh('Ground socket cap',verts,faces,mat)
    cap.data.materials.append(black)
    cap.data.polygons[-1].material_index = 1
    cap.scale = (scale,)*3
    cap.location = (x*cos(rot)-y*sin(rot), x*sin(rot)+y*cos(rot), z)
    cap.rotation_euler[2] = angle
    smooth(cap,.002,2,28)
    return cap

def tap(x,y,top,r,depth,pitch=.044):
    # Actual helical crest, truncated below the entry chamfer.
    pts, fs = [], []
    n = 48
    for i in range(int((depth-.04)/pitch*n)):
        a = tau*i/n
        z = top-.036-pitch*i/n
        for rad,dz in [(r+.003,0),(r-.016,-pitch*.37),(r-.016,-pitch*.52),(r+.003,-pitch*.92)]:
            pts.append((rad*cos(a),rad*sin(a),z+dz))
        if i:
            for k in range(3):
                a0 = i*4+k
                fs.append((a0-4,a0,a0+1,a0-3))
    o = mesh('Tapped bore',pts,fs,steel)
    o.data.shade_smooth()
    o.location = (x*cos(rot)-y*sin(rot), x*sin(rot)+y*cos(rot), 0)

# Ground deck, gasket, and machined base of the drive.
base = blank('Foot', 8.90,8.78,.72, .0,.45, casting, y=-.16)
mount(smooth(base,.058,4))
mount(smooth(blank('Compression gasket',8.85,8.73,.70,.45,.54,dark, y=-.16),.015))
body = blank('Housing', 8.94,8.82,.74, .54,1.88,silver, y=-.16)
holes = []
for i,(x,y) in enumerate([(-3.68,-3.78),(3.68,-3.78),(3.50,3.30),(-3.50,3.30)]):
    holes.append((x,y,[(.235,.4),(.235,1.42),(.433,1.42),(.433,1.835),(.478,1.88),(.478,2.)]))
    fastener(x,y,1.738,1.56, .211*i+.4)
bores(body,holes,96)
mount(smooth(body,.024,3))

collar('Inset foot',1.395,4.082,1.868,1.985,steel,.018)
collar('Gasket',1.395,4.012,1.98,2.024,dark,.006)
# The only coloured component.
sleeve = turn('Anodized stator',[
    (4.065,2.016),(4.128,2.079),(4.128,2.260),(4.112,2.276),
    (4.112,2.312),(4.128,2.328),(4.128,3.045),(4.055,3.118),
    (3.72,3.118),(3.72,3.174),(1.385,3.174),(1.385,2.016)],accent)
smooth(sleeve,.009,3)
collar('Outer seal',1.33,3.795,3.125,3.214,dark,.009)
collar('Turning land',1.33,3.882,3.205,3.284,steel,.009)
# Parent the head and its fasteners to the spindle for a future rotation.
spindle = link_obj('Spindle axis', None)
spindle.empty_display_type = 'PLAIN_AXES'
fixed = set(scene.objects)
# Ground table with tapped attachment points and through bore.
flange = turn('Rotating flange',[
    (3.812,3.264),(3.877,3.329),(3.877,3.784),(3.797,3.864),
    (3.602,3.864),(3.582,3.844),(3.554,3.844),(3.534,3.864),
    (2.430,3.864),(2.413,3.847),(2.392,3.847),(2.375,3.864),
    (2.065,3.864),(2.043,3.842),(2.043,3.700),(1.388,3.700),(1.388,3.264)],
    plate,640,cuts=[(bright,[0,2,4,6,8,10,12]),(steel,[5,9,13,14])])
holes = []
for i in range(12):
    a = radians(-19.5+i*30)
    x,y = 2.99*cos(a), 2.99*sin(a)
    if i%2 == 0:
        holes.append((x,y,[(.173,3.15),(.173,3.59),(.293,3.59),(.293,3.824),(.333,3.864),(.333,4.)]))
        fastener(x,y,3.791,1.01,.56*i)
    else:
        holes.append((x,y,[(.182,3.11),(.182,3.814),(.232,3.864),(.232,4.)]))
        tap(x,y,3.822,.182,.53)
bores(flange, holes,96)
mount(smooth(flange))
collar('Inner labyrinth',1.479,2.039,3.70,3.784,black,.01)
pilot = turn('Concentric pilot',[
    (1.895,3.784),(1.895,3.917),(1.851,3.961),(1.591,3.961),
    (1.543,3.913),(1.543,3.784)],steel,512,cuts=[(bright,[1,3]),(plate,[2])])
smooth(pilot,.007)
for part in set(scene.objects) - fixed:
    part.parent = spindle
collar('Bore seal',1.427,1.488,3.565,3.7,dark,.006)
collar('Cable pass through',1.312,1.387,1.89,3.565,steel,.034)
collar('Bore floor',.001,1.4,1.881,1.895,black,0)

# Studio lighting with a seamless background and large rectangular softboxes.
bpy.ops.mesh.primitive_plane_add(size=240,location=(0,0,0))
floor = bpy.context.object
floor.name = 'Sweep'
floor.data.materials.append(table)
world = bpy.data.worlds.new('White studio')
scene.world = world
world.use_nodes = True
env = world.node_tree.nodes.get('Background')
env.inputs[0].default_value = (.89,.94,1.,1)
env.inputs[1].default_value = .098
# The lit cyclorama stays outside the glossy reflection lobe on the part.
paper_tree = table.node_tree
light_path = paper_tree.nodes.new('ShaderNodeLightPath')
mix = paper_tree.nodes.new('ShaderNodeMixRGB')
mix.inputs[1].default_value = (.861,.877,.892,1.)
mix.inputs[2].default_value = (.034,.038,.043,1.)
paper_tree.links.new(light_path.outputs['Is Glossy Ray'],mix.inputs[0])
paper_tree.links.new(mix.outputs[0],paper_tree.nodes.get('Principled BSDF').inputs['Base Color'])

def aim(o, target):
    v = Vector(target) - o.location
    o.rotation_euler = v.to_track_quat('-Z','Y').to_euler()

def box(name, pos, target, w, h, power, tint=(1,1,1)):
    data = bpy.data.lights.new(name,'AREA')
    data.shape = 'RECTANGLE'
    data.size = w
    data.size_y = h
    data.energy = power
    data.color = tint
    light = link_obj(name,data)
    light.location = pos
    aim(light,target)
    return light

box('Key • silk',(-11,-6,9),(-3,0,1),6,9,880,(1,.988,.973))
box('Top bank',(-14,11,11),(-1,0,1),2.6,9,340)
box('Edge strip',(6,12,9),(0,0,2),3.4,12,1120,(.91,.96,1))
box('Vertical bounce',(-8,-9,5),(0,0,2),3,11,320)
box('Horizontal edge',(2,-12,2),(0,0,2),10,2,310)
box('Paper fill',(-13,2,10),(-10,0,0),13,24,7300)
cam = link_obj('Macro • 149 mm',bpy.data.cameras.new('Macro lens'))
elev = radians(38.5)
target = Vector((0,0,3.75))
distance = 54
cam.location = target + Vector((0,-distance*cos(elev),distance*sin(elev)))
aim(cam,target)
cam.data.lens = 149.
cam.data.shift_x = -.334
cam.data.shift_y = -.078
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = distance-2.10
cam.data.dof.aperture_fstop = .206
cam.data.dof.aperture_blades = 9
scene.camera = cam
bpy.ops.render.render(write_still=True)
