"""Blender 4.5 | A twelve second perspective Gantt background.

blender --background --python scene.py -- preview 0 90 180 270
blender --background --python scene.py -- render
blender --background --python scene.py -- alt 0
blender --background --python scene.py -- save
Animation is baked to F-curves. The saved scene needs no Python handlers.
"""
PALETTE = {
    "main": dict(bg="#04141b", ocean="#0b7a9e", blue="#3b78b5",
                 leaf="#3f9a5a", ice="#5fe3f0", accent="#d2714e", hot="#ffffff"),
    "alt":  dict(bg="#140828", ocean="#7A5CFF", blue="#7A5CFF",
                 leaf="#9CFF57", ice="#6FF7FF", accent="#F0329B", hot="#ffffff"),
}

import bpy
import sys
import random
import math
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent if HERE.name == "out" else HERE
OUT, WORK = ROOT / "out", ROOT / "work"
for directory in (OUT, WORK / "previews", WORK / "frames"):
    directory.mkdir(parents=True, exist_ok=True)
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
mode = args[0] if args else "preview"
colors = PALETTE["alt" if mode == "alt" else "main"]
N, FPS = 360, 30
TODAY, PERIOD = 12., 18.
SPEED = PERIOD / N
GROW = 1.19
WIDTH = .192
RNG = random.Random(5413)

def rgb(slot):
    def linear(byte):
        v = int(byte, 16)/255
        return v / 12.92 if v <= .04045 else ((v+.055)/1.055)**2.4
    return tuple(linear(colors[slot][i:i+2]) for i in (1,3,5))

def rgba(col, level=1):
    if isinstance(col,str):
        col = rgb(col)
    return tuple(level*x for x in col) + (1.,)

def ease(v):
    v = max(0., min(1., v))
    return v*v*(3-2*v)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Dayline | 12 seconds"
scene.frame_start, scene.frame_end = 0, N-1
scene.render.fps = FPS
scene.render.resolution_x, scene.render.resolution_y = 1920,1080
scene.render.resolution_percentage = 100
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices_for_type("OPTIX")
    for device in prefs.devices:
        device.use = (device.type == "OPTIX")
    if any(d.use for d in prefs.devices):
        scene.cycles.device = 'GPU'
except (RuntimeError,TypeError):
    scene.cycles.device = 'CPU'
scene.cycles.samples = 24
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = False
scene.cycles.use_animated_seed = False
scene.cycles.max_bounces = 0
scene.cycles.use_light_tree = False
scene.cycles.pixel_filter_type = "BLACKMAN_HARRIS"
scene.cycles.filter_width = 1.45
scene.render.use_persistent_data = True
scene.render.dither_intensity = 0
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.compression = 12
scene.render.filepath = "//frames/"
scene.world = bpy.data.worlds.new("Night")
scene.world.color = rgb("bg")
bpy.context.preferences.filepaths.save_version = 0

def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

def make_obj(name, data, group):
    o = bpy.data.objects.new(name,data)
    group.objects.link(o)
    return o

stage = collection("00   |   Perspective & calendar")
dust = collection("01   |   Distant lights")
sparks = collection("02   |   Leading edge particles")
az, pitch = math.radians(39.5), math.radians(26)
forward = Vector((math.sin(az)*math.cos(pitch), math.cos(az)*math.cos(pitch), -math.sin(pitch)))
right = Vector((math.cos(az), -math.sin(az), 0))
up = right.cross(forward)
cam = make_obj("Fixed view",bpy.data.cameras.new("34 mm"), stage)
cam.location = -32*forward
cam.rotation_euler = forward.to_track_quat('-Z','Y').to_euler()
cam.data.lens = 34
cam.data.shift_x,cam.data.shift_y = -.065,.042
cam.data.clip_end = 500
cam.data.passepartout_alpha = 1.
scene.camera = cam

def key(o, prop, frame, value, index=-1):
    if index == -1:
        setattr(o, prop, value)
    else:
        getattr(o,prop)[index] = value
    o.keyframe_insert(data_path=prop, frame=frame, index=index)

class Shader:
    """Small node helpers. Nodes flow from left to right in the material editor."""
    def __init__(self,name,swatch):
        self.mat = bpy.data.materials.new(name)
        self.mat.diffuse_color = rgba(swatch)
        self.mat.use_nodes = True
        self.mat.cycles.emission_sampling = "NONE"
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self.levels = {}
        self.heights = {}

    def node(self,kind,links=(),**opts):
        n = self.nt.nodes.new('ShaderNode'+kind)
        for k,v in opts.items():
            setattr(n,k,v)
        layer = 0
        for i,v in enumerate(links):
            if v is None:
                continue
            if isinstance(v,bpy.types.NodeSocket):
                self.nt.links.new(v,n.inputs[i])
                layer = max(layer, self.levels[v.node]+1)
            else:
                n.inputs[i].default_value = v
        self.levels[n] = layer
        n.location = (layer*210-900, self.heights.get(layer,0))
        self.heights[layer] = n.location.y-(460 if kind in ("TexCoord","NewGeometry","ObjectInfo") else 245)
        return n

    def math(self,op,*values,clamp=False):
        return self.node("Math",values,operation=op,use_clamp=clamp).outputs[0]
    def add(self,a,b): return self.math("ADD",a,b)
    def sub(self,a,b): return self.math("SUBTRACT",a,b)
    def mul(self,a,*rest):
        for b in rest:
            a = self.math("MULTIPLY",a,b)
        return a
    def ramp(self,x,lo,hi):
        return self.node("MapRange",(x,lo,hi,0.,1.),interpolation_type='SMOOTHSTEP',clamp=True).outputs[0]
    def vec(self,socket): return self.node("SeparateXYZ",(socket,)).outputs
    def mix(self,f,a,b,op='MIX'):
        return self.node("MixRGB",(f,a,b),blend_type=op).outputs[0]
    def finish(self,c):
        emit = self.node('Emission',(c,)).outputs[0]
        self.node("OutputMaterial",(emit,))
        return self.mat
    def window(self):
        return self.vec(self.node("TexCoord").outputs['Window'])
    def left(self,x):
        return self.add(self.mul(.012,self.ramp(x,.21,.38)),self.mul(.988,self.ramp(x,.347,.507)))

def calendar():
    s = Shader("Calendar | day divisions & travelling light","bg")
    x,y,z = s.vec(s.node("NewGeometry").outputs["Position"])
    u,v,_ = s.window()
    phase = s.node("Value",label="Elapsed cycles").outputs[0]
    key(phase,'default_value',0,0.)
    key(phase,'default_value',N,1.)
    gx = s.add(s.add(x,.55), s.mul(PERIOD,phase))
    gy = s.add(y,1.25)
    def distance(t,step):
        return s.math("ABSOLUTE",s.sub(s.math("FLOORED_MODULO",s.add(t,step/2),step),step/2))
    day = s.ramp(distance(gx,PERIOD/4),.024,0.)
    rail = s.ramp(distance(gy,4.5),.024,0.)
    # The phase displacement of each travelling glint is a full number of cycles.
    def pulse(t,step,half):
        return s.ramp(distance(t,step),half,0.)
    p = pulse(s.add(s.add(x,s.mul(y,2.75)),s.mul(phase,-36.)),36.,1.85)
    q = pulse(s.add(s.add(y,s.mul(x,3.1)),s.mul(phase,37.)),37.,2.45)
    line = s.math('MAXIMUM',day,rail)
    glints = s.add(s.mul(p,rail),s.mul(q,day))
    horizon = s.mul(s.ramp(v,1.045,.585),s.add(.135,s.mul(.865,s.ramp(u,.18,.55))))
    halo = s.mul(s.ramp(u,.1,.75),s.ramp(v,.02,.5),s.ramp(v,1.08,.62))
    bg = s.mix(halo,rgba("bg"),rgba("ocean",.010),"ADD")
    c = s.mix(s.mul(horizon,line),bg,rgba("ice",.027),'ADD')
    c = s.mix(s.mul(horizon,line),c,rgba("blue",.034),'ADD')
    tint = s.mix(s.ramp(y,-9.,4.),rgba("ice",.32),rgba("blue",.45))
    return s.finish(s.mix(s.mul(horizon,s.ramp(u,.23,.48),glints),c,tint,'ADD'))

def mesh(name,verts,faces,mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.update()
    data.materials.append(mat)
    return data

floor = mesh("Calendar plane",[(-50,-50,0),(280,-50,0),(280,280,0),(-50,280,0)],[(0,1,2,3)],calendar())
make_obj("Dates  |  4 divisions / loop",floor,stage)

def task_shader(slot):
    s = Shader("Work  |  "+slot,slot)
    info = s.node("ObjectInfo")
    length,visible,_ = s.vec(info.outputs['Color'])
    end = s.vec(s.node("TexCoord").outputs['Generated'])[0]
    dx = s.mul(s.sub(1.,end),length,20.)
    nx,ny,nz = s.vec(s.node("NewGeometry").outputs["Normal"])
    shade = s.sub(s.add(1.,s.mul(.33,nz)),s.mul(.38,s.math('ABSOLUTE',nx)))
    strength = dict(ice=1.04,blue=1.48,leaf=1.64,accent=1.14,ocean=1.55)[slot]
    if mode=="alt":
        strength = 1.09
    base = s.mix(1.,rgba(slot,strength),shade,"MULTIPLY")
    light = s.mul(s.ramp(dx,1.16,0.),info.outputs["Alpha"])
    core = s.mul(s.ramp(dx,.51,0.),info.outputs["Alpha"])
    c = s.mix(light,base,rgba(slot,2.15),"ADD")
    c = s.mix(core,c,rgba("hot",3.65),"ADD")
    mask = s.mul(s.left(s.window()[0]),visible)
    return s.finish(s.mix(mask,rgba("bg"),c))

def cuboid(material):
    verts = [(x,y,z) for z in (-.5,.5) for y in (-.5,.5) for x in (0.,1.)]
    faces = [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]
    return mesh(material.name,verts,faces,material)

def fleck(slot):
    s = Shader("Sparks  |  "+slot,slot)
    mat = s.finish(s.mix(.055,rgba(slot,4.1),rgba('hot',2.8)))
    return mesh("Spark  |  "+slot,[(1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)],
                [(i,j,k) for i in (0,1) for j in (2,3) for k in (4,5)],mat)

bars = {k:cuboid(task_shader(k)) for k in ['ocean','blue','leaf','ice','accent']}
bits = {k:fleck(k) for k in bars}

def stars():
    for j in range(3):
        s = Shader("Dust  |  %d"%j,'ice')
        m = s.finish(s.mix(.48,rgba('hot',.75),rgba('ice')))
        verts,faces = [],[]
        for i in range([146,94,39][j]):
            u,v = RNG.uniform(0,1920),RNG.uniform(0,1080)
            unit = 22/(1920*34/36)
            center = cam.location+forward*22+unit*((u-1084.8)*right+(v-459.36)*up)
            r = (.37+.15*j)*unit*RNG.uniform(.74,1.18)*(.38+.62*ease(u/900))
            faces.append(tuple(range(len(verts),len(verts)+8)))
            for a in range(8):
                angle = math.pi*a/4
                verts.append(center+r*(math.cos(angle)*right+math.sin(angle)*up))
        make_obj("Pinpoints %d"%j,mesh("Pinpoints",verts,faces,m),dust)

stars()

# Each row is (height across the floor, elevation, main colour, tasks).
# For each task the pair is (age in world units at frame zero, duration in units).
# "m" denotes a cubic milestone. Only long tasks emit a trail while growing.
ROWS = [
    (10.,5.35,"blue",[(8.1,5.6),(1.6,"m")]),
    (8.6,4.85,"blue",[(6.3,9.1),(14.55,6.9)]),
    (7.6,4.64,"ocean",[(3.5,5.6),(12.7,7.85),(15.1,"m")]),
    (6.4,4.45,"blue",[(9.7,12.55),(14.1,3.25)]),
    (5.2,4.2,"ocean",[(4.8,2.8),(6.2,"m"),(14.6,7.2)]),
    (4.,3.55,"blue",[(11.7,6.9),(2.45,"m")]),
    (2.4,2.63,"ocean",[(6.2,7.9),(11.8,3.55)]),
    (1.2,2.56,"ice",[(9.35,12.6),(11.95,1.95),(14.3,"m")]),
    (0.,2.45,"ice",[(5.9,8.5),(12.7,5.5),(14.8,"m")]),
    (-1.4,2.08,"ocean",[(10.6,5.1)]),
    (-3.4,1.42,"accent",[(a,.54) for a in (2.,4.2,6.4,8.6,13.,15.2)]),
    (-4.8,1.18,"leaf",[(11.8,.75),(8.5,"m"),(5.4,1.5)]),
    (-5.95,1.06,"leaf",[(9.7,12.65),(12.7,2.05)]),
    (-7.6,.62,"leaf",[(8.1,"m"),(5.35,.42),(2.1,"m")]),
    (-9.35,.52,"ocean",[(11.85,1.5),(4.3,5.4),(8.2,"m")]),
    (-10.5,.65,"blue",[(3.6,1.3),(12.9,"m"),(8.4,1.75)]),
    (-11.95,.3,"ice",[(6.45,"m"),(7.85,"m"),(11.2,1.55)]),
]

def sparkle_pattern(slot):
    result = []
    for i in range(13):
        angle = RNG.uniform(0,2*math.pi)
        spread = RNG.uniform(.16,.39)
        result.append((RNG.randrange(20,39),RNG.random(),RNG.uniform(.025,.08),
                       Vector((RNG.uniform(.02,.57),math.sin(angle)*spread,math.cos(angle)*spread))))
    return result

def sparkle(y,z,slot,start,span,pattern):
    stop = start+span
    if stop <= 0 or start >= N:
        return
    for life,offset,r,delta in pattern:
        o = make_obj("Flight  |  "+slot,bits[slot],sparks)
        launch = start-(1.-offset)*life
        for k in range(math.ceil((span+life)/life)):
            a,b = launch+life*k,launch+life*(k+1)
            if b<start or a>stop or b<0 or a>N:
                continue
            # Reset between two distinct, zero-radius keys; avoid coalescing keys
            # close to the F-curve tolerance on either side of a loop boundary.
            times = [a,a+life*.2,a+life*.5,a+life*.75,b-.5]
            for t in times:
                f = (t-a)/life
                intensity = ease((t-start)/12)*ease((stop-t)/12)
                pos = Vector((TODAY+(GROW-1)*SPEED*(t-start), y,z))+delta*(.15+1.35*f)
                pos.z -= .135*f*f
                size = r*intensity*(math.sin(math.pi*f)**.7) if t!=times[-1] else 0.
                key(o,"location",t,pos)
                key(o,"scale",t,(size,)*3)

def track(i,y,z,slot,tasks):
    group = collection("%02d   |   %s"%(10+i,slot.title()))
    ordered = sorted(tasks)
    for j,(age,duration) in enumerate(ordered):
        previous = ordered[j-1][0] - (PERIOD if j==0 else 0)
        assert age - previous > (WIDTH*1.12 if duration=="m" else duration), (i,j)
    for j,(age,duration) in enumerate(tasks):
        cube = duration=="m"
        width = WIDTH*(1.12 if cube else 1)
        length = width if cube else duration
        active = length>=4.8
        span = length/(SPEED*GROW)
        pattern = sparkle_pattern(slot) if active else None
        # Separate copies pass through the fixed birth plane. No visible object teleports.
        for cycle in range(-2,2):
            start = float(round(-age/SPEED+N*cycle,6))
            if start>N or start+((TODAY+length+24)/SPEED)<0:
                continue
            obj = make_obj(("Milestone" if cube else "Task")+" %02d.%02d  |  %s"%(i+1,j+1,slot),bars[slot],group)
            obj.location=(TODAY,y,z)
            obj.scale=(length,width,width)
            obj.color=(length/20.,1.,0.,0.)
            key(obj,"location",start,TODAY,0)
            key(obj,"location",N,TODAY-(N-start)*SPEED,0)
            key(obj,"scale",start,0.,0)
            key(obj,"scale",start+span,length,0)
            for ax in (1,2):
                key(obj,"scale",start,0.,ax)
                key(obj,"scale",start+6.,width,ax)
            key(obj,"color",start,0.,0)
            key(obj,"color",start+span,length/20.,0)
            for t in (0,3,6,9,12):
                key(obj,"color",start+t,ease(t/12),1)
            if active:
                for t in (0,4,8,12,16,span-16,span-12,span-8,span-4,span):
                    key(obj,"color",start+t,ease(t/16)*ease((span-t)/16),3)
                sparkle(y,z,slot,start,span,pattern)

for idx,row in enumerate(ROWS):
    track(idx,*row)

for action in bpy.data.actions:
    for curve in action.fcurves:
        for point in curve.keyframe_points:
            point.interpolation = 'LINEAR'

scene.use_nodes=True
comp = scene.node_tree
comp.nodes.clear()
raw = comp.nodes.new("CompositorNodeRLayers")
raw.location=(-340,60)
glow = comp.nodes.new("CompositorNodeGlare")
glow.glare_type = "FOG_GLOW"
glow.quality = "HIGH"
glow.inputs["Threshold"].default_value=.86
glow.inputs["Strength"].default_value=.43
glow.inputs["Size"].default_value=.24
glow.location=(-60,60)
out = comp.nodes.new("CompositorNodeComposite")
out.location=(260,60)
comp.links.new(raw.outputs["Image"],glow.inputs["Image"])
comp.links.new(glow.outputs["Image"],out.inputs["Image"])
scene.frame_set(0)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space = area.spaces.active
            space.region_3d.view_perspective='CAMERA'
            space.overlay.show_overlays=False
            space.shading.color_type='MATERIAL'
            space.shading.light='FLAT'

if mode in ("save","render"):
    source = bpy.data.texts.new("scene.py")
    source.from_string(HERE.joinpath("scene.py").read_text(encoding="utf8"))
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"scene.blend"),compress=True)
if mode == "render":
    scene.render.filepath = str(WORK/"frames"/"f_####")
    if len(args)>1:
        scene.frame_start=int(args[1])
    if len(args)>2:
        scene.frame_end=int(args[2])
    bpy.ops.render.render(animation=True)
elif mode != "save":
    for f in map(int,args[1:] or [0]):
        scene.frame_set(f)
        scene.render.filepath=str(WORK/"previews"/f"{mode}_{f:03d}.png")
        bpy.ops.render.render(write_still=True)
