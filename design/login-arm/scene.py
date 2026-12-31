"""ONE AUTOMATION | six-axis manipulator, orthographic technical illustration.

From the directory that contains out/ and work/, run the following in order
    blender -b --factory-startup -P out/scene.py -- 10
    python -B out/scene.py 10

Blender builds the articulated assemblies and traces one primary ray per
subpixel. The second pass (numpy, OpenCV) inks only the visible boundaries.
The number is the supersampling factor, in samples per CSS pixel per axis.
"""
from pathlib import Path
from math import sin, cos, acos, atan2, radians, pi, tau
import sys
import numpy as np

DEST = Path(__file__).resolve().parent
WORK = DEST.parent / 'work'
WORK.mkdir(exist_ok=True)
SS = int(sys.argv[-1]) if sys.argv[-1].isnumeric() else 10
WIDTH, HEIGHT = 900, 900
PAPER, PORCELAIN, COOL, STEEL, RECESS, DARK, INK, TEAL, CHROME = range(9)
FINE, PART, SHELL = range(3)


def develop():
    import cv2
    cv2.setNumThreads(6)
    # Red holds the component number with two bits for its line weight.
    # Green holds the finish and the face group. Blue is camera distance.
    raw = cv2.imread(str(WORK / 'surfaces.png'), cv2.IMREAD_UNCHANGED)
    assert raw.dtype == np.uint16 and raw.shape[:2] == (HEIGHT*SS, WIDTH*SS)
    img = np.empty((HEIGHT*2, WIDTH*2, 3), 'uint8')
    fills = np.uint8([[255]*3, [249,250,250], [240,242,243], [221,225,227],
                      [170,177,181], [92,101,106], [46,54,58], [0,98,130], [255]*3])
    ink = np.float32([42,49,53])
    for row in range(0,HEIGHT,100):
        y = max(0, row-4)
        strip = raw[y*SS:(row+104)*SS]
        surf = np.rint(strip[:,:,2] / np.float32(4)).astype('int32')
        tag = np.rint(strip[:,:,1] / np.float32(32)).astype('int32')
        depth = strip[:,:,0].astype('int32')
        mat = tag // 128
        rank = surf % 4
        edges = np.zeros(surf.shape, np.uint8)
        for axis in (0,1):
            a = (slice(1,None),slice(None))[::1-2*axis]
            b = (slice(None,-1),slice(None))[::1-2*axis]
            jump = np.abs(depth[a]-depth[b])
            rim = (surf[a]==0) != (surf[b]==0)
            detail = np.where(surf[a]!=surf[b], np.minimum(rank[a],rank[b])+2,
                              np.where(tag[a]!=tag[b], 1, 0))
            detail = np.where((jump>400)&(detail>0),4,detail)
            detail = np.where(rim,5,detail).astype('uint8')
            np.maximum(edges[a],detail,out=edges[a])
            np.maximum(edges[b],detail,out=edges[b])
        coverage = np.zeros(surf.shape,'float32')
        # Stroke diameters at 1:1. Distance is measured from both inside
        # and outside samples for a centred line at an occlusion boundary.
        for level, width, opacity in [(1,.53,.84),(2,.62,.94),(3,.84,1),
                                      (4,1.04,1),(5,1.43,1)]:
            dist = cv2.distanceTransform(np.uint8(edges<level),cv2.DIST_L2,5)
            alpha = np.clip(.5*width*SS+.16-dist,0,1)*opacity
            np.maximum(coverage,alpha,out=coverage)
        colors = fills[mat].astype('float32')
        tone = np.clip(strip[:,:,1].astype('int32') - tag*32,0,13)
        colors -= np.where(mat <= COOL,tone,0)[:,:,None]
        lines = np.where((mat==TEAL)[:,:,None],np.float32(255),ink)
        final = colors + coverage[:,:,None]*(lines-colors)
        offset=(row-y)*SS
        img[row*2:(row+100)*2] = cv2.resize(
            np.uint8(np.clip(final[offset:offset+SS*100]+.5,0,255)),
            (WIDTH*2,200), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(DEST/'manipulator.png'),img[:,:,::-1],
                [cv2.IMWRITE_PNG_COMPRESSION,8])


if __name__ == '__main__' and 'bpy' not in sys.modules:
    develop()
    sys.exit()

import bpy
from mathutils import Vector, Matrix

X,Y,Z = np.eye(3)
O = 0*X
FRONT = -Y
def unit(a):
    return a/np.linalg.norm(a)

def plane(n, u=None):
    if u is None:
        u=Z if abs(n@Z)<.96 else X
    u=unit(u-n*(u@n))
    return u, np.cross(n,u)

scene = bpy.context.scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
prefs=bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'
prefs.get_devices()
for dev in prefs.devices:
    dev.use=dev.type=='OPTIX'
scene.cycles.device='GPU'
scene.cycles.samples=1
scene.cycles.use_adaptive_sampling=False
scene.cycles.use_denoising=False
scene.cycles.max_bounces=0
scene.cycles.filter_width=.01
scene.cycles.pixel_filter_type='GAUSSIAN'
scene.cycles.use_auto_tile=True
scene.cycles.tile_size=2048
scene.render.resolution_percentage=100
scene.render.resolution_x=WIDTH*SS
scene.render.resolution_y=HEIGHT*SS
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB'
scene.render.image_settings.color_depth='16'
scene.render.image_settings.compression=8
scene.render.dither_intensity=0
scene.render.filepath=str(WORK/'surfaces.png')
scene.view_settings.view_transform='Raw'
scene.world = bpy.data.worlds.new('Paper')
scene.world.color=(0,0,0)

shader=bpy.data.materials.new('Component / face / distance')
shader.use_nodes=True
tree=shader.node_tree
tree.nodes.clear()
def node(kind):
    return tree.nodes.new('ShaderNode'+kind)
attr=node('Attribute')
attr.attribute_name='drawing'
split=node('SeparateXYZ')
tree.links.new(attr.outputs['Vector'],split.inputs[0])
combine=node('CombineXYZ')
tree.links.new(split.outputs[0],combine.inputs[0])
# The low bits of the face channel hold a very light wash on turned-away
# surfaces. Keep this independent from edge classification.
dot=node('VectorMath')
dot.operation='DOT_PRODUCT'
dot.inputs[1].default_value=(-.94,.11,-.325)
tree.links.new(node('NewGeometry').outputs['Normal'],dot.inputs[0])
maxdot=node('Math')
maxdot.operation='MAXIMUM'
maxdot.inputs[1].default_value=0
tree.links.new(dot.outputs[1],maxdot.inputs[0])
wash=node('Math')
wash.operation='MULTIPLY_ADD'
wash.inputs[1].default_value=13/65535
tree.links.new(maxdot.outputs[0],wash.inputs[0])
tree.links.new(split.outputs[1],wash.inputs[2])
tree.links.new(wash.outputs[0],combine.inputs[1])
zdist=node('Math')
zdist.operation='DIVIDE'
zdist.inputs[1].default_value=40
tree.links.new(node('CameraData').outputs['View Z Depth'],zdist.inputs[0])
tree.links.new(zdist.outputs[0],combine.inputs[2])
emission=node('Emission')
tree.links.new(combine.outputs[0],emission.inputs[0])
tree.links.new(emission.outputs[0],node('OutputMaterial').inputs[0])

def assembly(name, pivot, parent=None):
    global group, points, polys, styles
    flush()
    group=bpy.data.objects.new(name,None)
    scene.collection.objects.link(group)
    group.location=Vector(pivot/100)
    bpy.context.view_layer.update()
    if parent is not None:
        group.parent=parent
        group.matrix_parent_inverse=parent.matrix_world.inverted()
    points,polys,styles=[],[],[]
    return group

def flush():
    if not points:
        return
    name=group.name+' | components'
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata((np.asarray(points)/100-np.array(group.location)).tolist(),[],polys)
    mesh.materials.append(shader)
    attr=mesh.attributes.new('drawing','FLOAT_VECTOR','FACE')
    attr.data.foreach_set('vector',(np.asarray(styles,dtype='float32')/65535).ravel())
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    obj.parent=group

points=[]
serial=0

def surface(rings, tags, grade, caps=None):
    global serial
    serial+=1
    key=4*(serial*4+grade)
    start=len(points)
    n=len(rings[0])
    for ring in rings:
        points.extend(ring)
    if caps:
        polys.append(tuple(reversed(range(start,start+n))))
        styles.append((key,32*(caps[0]*128+126),0))
    for i,tag in enumerate(tags):
        a=start+i*n
        b=a+n
        if isinstance(tag,int):
            styles.extend([(key,tag*32,0)]*n)
        else:
            styles.extend([(key,int(code)*32,0) for code in tag])
        polys.extend((a+j,a+(j+1)%n,b+(j+1)%n,b+j) for j in range(n))
    if caps:
        last=start+(len(rings)-1)*n
        polys.append(tuple(range(last,last+n)))
        styles.append((key,32*(caps[1]*128+127),0))


def lathe(o,n,sections,fill=PAPER,grade=PART,res=0,u=None,caps=True):
    # An optional third profile coordinate specifies the finish of a band.
    # The fourth coordinates group multiple tangent sections together.
    if not res:
        r=max(s[1] for s in sections)
        res=160 if r>57 else 96 if r>20 else 64 if r>8 else 32 if r>3 else 20
    u,v=plane(n,u)
    a=np.arange(res)[:,None]*(tau/res)
    spokes=np.cos(a)*u+np.sin(a)*v
    rings=[o+n*s[0]+s[1]*spokes for s in sections]
    tags=[]
    for i,s in enumerate(sections[1:]):
        shade=s[2] if len(s)>2 else fill
        code=s[3] if len(s)>3 else i
        if res<10:
            tags.append(shade*128+code*res+np.arange(res))
        else:
            tags.append(shade*128+code)
    surface(rings,tags,grade,(fill,fill) if caps else None)

def drum(o,n,a,b,r,bevel=0,fill=PAPER,grade=PART,res=0,u=None):
    c=min(bevel,(b-a)*.49)
    profile=[(a,r-c),(a+c,r),(b-c,r),(b,r-c)] if c else [(a,r),(b,r)]
    lathe(o,n,profile,fill,grade,res,u)

def hoop(o,n,t,r,w,shade=PAPER,grade=FINE):
    lathe(o,n,[(t-.4,r),(t,r),(t,r-w),(t-.4,r-w)],shade,grade,caps=False)

def outline(nodes):
    # Exact common tangents of a convex casting specified by its corner radii.
    p=np.float64(nodes)
    a=[]
    for i,(x,y,r) in enumerate(p):
        for x2,y2,r2 in p[i+1:]:
            dx,dy=x2-x,y2-y
            d=np.hypot(dx,dy)
            if abs(r-r2)>=d-1e-5:
                continue
            for sign in (-1,1):
                t=atan2(dy,dx)+sign*acos((r-r2)/d)
                h=np.array([cos(t),sin(t),1])
                if np.max(p@h)-(p[i]@h)<1e-5:
                    a.append(t%tau)
    a=sorted(set(round(t,7) for t in a))
    arcs=[]
    groups=[]
    for j,t in enumerate(a):
        end=a[(j+1)%len(a)]+(tau if j==len(a)-1 else 0)
        if end-t<1.e-5:
            continue
        mid=.5*(t+end)
        x,y,r=p[np.argmax(p@np.array([cos(mid),sin(mid),1]))]
        steps=max(3,int(np.ceil((end-t)*min(26,3*np.sqrt(r)))))
        for angle in np.linspace(t,end,steps+1):
            arcs.append((x,y,r,cos(angle),sin(angle)))
        groups.extend([2*j]*steps+[2*j+1])
    x,y,r,c,s=np.float64(arcs).T
    return x[:,None],y[:,None],r[:,None],c[:,None],s[:,None],np.asarray(groups)

def casting(o,n,u,nodes,a,b,bevel=0,fill=PAPER,grade=SHELL,facets=False):
    u,v=plane(n,u)
    x,y,r,c,s,g=outline(nodes)
    bevel=min(bevel,float(r.min())-.03,(b-a)*.47)
    if bevel>0:
        profile=[(a,bevel),(a+bevel,0),(b-bevel,0),(b,bevel)]
    else:
        profile=[(a,0),(b,0)]
    rings=[o+n*t+u*(x+c*(r-dr))+v*(y+s*(r-dr)) for t,dr in profile]
    tags=[fill*128+24*i+(g if facets else 0) for i in range(len(profile)-1)]
    surface(rings,tags,grade,(fill,fill))

def box(o,n,u,w,h,d,r=1,bevel=0,fill=PAPER,grade=PART,facets=True):
    r=min(w/2-.02,h/2-.02,r)
    nodes=[(ix*(w/2-r),iy*(h/2-r),r) for ix in (-1,1) for iy in (-1,1)]
    casting(o,n,u,nodes,-d/2,d/2,bevel,fill,grade,facets)

def screw(p,n,r=4,washer=False,shade=COOL,slot=DARK,phase=0):
    u,v=plane(n)
    if washer:
        drum(p,n,-r*.18,r*.22,r*1.38,0,shade,FINE)
        p=p+n*(r*.22)
    drum(p,n,-r*.12,r*.36,r,0,shade,FINE,24)
    drum(p,n,r*.353,r*.39,r*.50,0,slot,FINE,6,u*cos(phase)+v*sin(phase))

def bolts(o,n,t,r,count,size,washer=False,shade=COOL,slot=DARK,phase=0):
    u,v=plane(n)
    for a in np.arange(count)*tau/count+phase:
        screw(o+n*t+r*(cos(a)*u+sin(a)*v),n,size,washer,shade,slot,a)

def hose(path,r,pitch=0,finish=PORCELAIN,grade=PART):
    # Sweep a flexible sleeve along a chain of tangent cubic splines.
    coords=[]
    for k in range(0,len(path)-1,3):
        p,q,b,c=path[k:k+4]
        t=np.linspace(0,1,121)[:,None]
        section=(1-t)**3*p+3*t*(1-t)**2*q+3*t*t*(1-t)*b+t**3*c
        coords.extend(section[:-1])
    coords=np.array(coords+[c])
    chain=np.r_[0,np.cumsum(np.linalg.norm(np.diff(coords,axis=0),axis=1))]
    step=pitch/3 if pitch else 2.5
    lengths=np.linspace(0,chain[-1],int(chain[-1]/step)+2)
    samples=np.stack([np.interp(lengths,chain,col) for col in coords.T],axis=-1)
    angles=tau*np.arange(32)[:,None]/32
    rings=[]
    bands=[]
    u=Y
    for j,(p,tangent) in enumerate(zip(samples,np.gradient(samples,axis=0))):
        u,v=plane(unit(tangent),u)
        radius=r-(.34 if pitch and j%3==0 else 0)
        rings.append(p+radius*(np.cos(angles)*u+np.sin(angles)*v))
        bands.append(finish*128+(int(j/3)%2 if pitch else 0))
    surface(rings,bands[:-1],grade,(finish,finish))

def gland(p,n,r):
    drum(p,n,-.55*r,.28*r,r*1.26,.05*r,PORCELAIN)
    drum(p,n,.28*r,1.06*r,r*1.11,0,PAPER,PART,6)
    lathe(p,n,[(1.05*r,.9*r),(1.21*r,.9*r),(1.21*r,1.01*r),
               (1.88*r,1.01*r),(2*r,.85*r),(2.13*r,.85*r)],PAPER,PART)
    return p+n*(2.1*r)

# The joint axes are stored as empties in the Blender hierarchy.
S = -23*X
E = 128*X+406*Z
W = -374*X+351*Z
B = S-23*X+17*Y
L = unit(E-S)
R = np.cross(L,FRONT)
D = unit(W-E)
T = np.cross(FRONT,D)*-1
U = unit(-.36*X-Z)
V = np.cross(FRONT,U)
az=radians(28)
el=radians(18)
H=cos(az)*X-sin(az)*Y
K=sin(az)*X+cos(az)*Y
Q=cos(el)*Z+sin(el)*K
C=sin(el)*Z-cos(el)*K
origin = H*(540+WIDTH/2-1096)+Q*(659-HEIGHT/2)
cam=bpy.data.cameras.new('Axonometric')
cam.type='ORTHO'
cam.ortho_scale=HEIGHT/100
camera=bpy.data.objects.new('Drawing',cam)
scene.collection.objects.link(camera)
camera.matrix_world=Matrix(np.column_stack([H,Q,C]).tolist()).to_4x4()
camera.location=Vector(origin/100+20*C)
scene.camera=camera

base=assembly('00  Bed', B-251*Z)
box(B-321*Z,Z,X,414,386,42,37,6,PORCELAIN,SHELL)
lathe(B,Z,[(-304,188),(-298,194),(-272,194),(-267,189),(-267,163),
           (-247,159),(-242,159),(-242,158),(-209,158),(-205,154)],PAPER,SHELL)
drum(B,Z,-208,-201,150,1,STEEL)
bolts(B,Z,-267,177,20,7,True,PORCELAIN)
for x in (-1,1):
    for y in (-1,1):
        screw(B+169*x*X+154*y*Y-300*Z,Z,12,True)

waist=assembly('01  Slew',B-202*Z,base)
lathe(B,Z,[(-202,154),(-199,157),(-185,157),(-185,162),(-179,168),
           (-157,168),(-152,163),(-152,148),(-141,139),(-125,136)],PAPER,SHELL)
hoop(B,Z,-184,161,5)
bolts(B,Z,-152,153,24,5,False,PORCELAIN)
# Cast swivel support, rear drive and pivot boss
casting(S,FRONT,X,[(-104,-129,20),(61,-124,22),(0,0,117)],-122,28,14,PAPER,SHELL)
casting(S,FRONT,X,[(-105,-130,14),(67,-130,14),(-4,-60,61)],-84,69,9,PAPER,SHELL)
lathe(S,Y,[(114,104),(137,104),(141,100),(141,84),(156,84),(159,81),
           (159,66),(227,66),(231,62)],PORCELAIN,SHELL)
drum(S,Y,230,246,56,3)
box(S+206*Y-61*X,-X,Y,65,65,34,10,4,PORCELAIN)
drum(S,FRONT,12,51,116,4)
drum(S,FRONT,48,57,109,2,STEEL)
# Auxiliary connector tray
c=B-X*133+Y*56-Z*77
box(c,-X,Y,153,91,50,16,5)
box(c-26*X,-X,Y,130,73,4,7,1,COOL)
for i in (-49,0,43):
    for j in (-28,28):
        screw(c-28*X+i*Y+j*Z,-X,2.6)
for i,r in [(-28,18),(22,14)]:
    a=c+i*Y
    drum(a,-X,26,34,r+3,1,PAPER)
    drum(a,-X,34,45,r,1,PORCELAIN,PART,8)
    lathe(a,-X,[(45,r-3),(51,r-3),(51,r),(70,r),(72,r-2),
                (72,r-4),(82,r-4),(88,r-6)],PAPER,PART)
    drum(a,-X,54,59,r+1,0,PORCELAIN)
    p=a-88*X
    end=p-X*(108+i*.16)-Z*218+Y*33
    hose([p,p-X*108,end-5*X+105*Z,end],r-7,0,PORCELAIN)
    for j in (0,3,6):
        drum(a,-X,73+j,74+j,r-3.5,0,PORCELAIN,FINE)

link=assembly('02  Shoulder',S,waist)
# Deep load-bearing rib and the wide radiused shell of the upper arm
casting(S,FRONT,L,[(32,2,94),(402,10,74)],-29,62,12,PORCELAIN)
casting(S,FRONT,L,[(0,0,125),(np.linalg.norm(E-S),0,107)],45,158,10,PAPER)
# Flush service panel with a shallow reveal following the casting
panel=[(157,-30,19),(153,37,20),(298,34,17),(302,-28,17)]
casting(S,FRONT,L,panel,155,160,1.7,PORCELAIN,PART)
inset=[(x,y,r-5) for x,y,r in panel]
casting(S,FRONT,L,inset,159,160.4,0,PAPER,FINE)
for x,y,r in panel:
    screw(S+160.4*FRONT+x*L-y*R,FRONT,3.1)
for x in range(191,233,8):
    box(S+160.45*FRONT+x*L-3*R,FRONT,R,51,2.8,.35,1.35,0,RECESS,FINE,False)
for i in (-1,1):
    for t in (126,315):
        p=S+158*FRONT+t*L+70*i*R
        drum(p,FRONT,-1,1.5,8,0,PORCELAIN,FINE)
        screw(p+1.5*FRONT,FRONT,4.2)
# Tapped fixtures on the inner mounting face
normal=unit(-R+L*18/np.linalg.norm(E-S))
rail=np.cross(normal,FRONT)
for x in (151,248):
    p=S+normal*125+rail*x+FRONT*101
    for i in (-1,1):
        drum(p+i*18*FRONT,normal,-1,1,7,0,PAPER,PART)
        screw(p+i*18*FRONT+normal,normal,4.4)
# Joint two bearing, inspection plug, and edge fasteners
lathe(S,FRONT,[(154,114),(164,114),(167,111),(167,96),
               (170,94),(172,94),(175,91)],PAPER,SHELL)
bolts(S,FRONT,167,104,16,4.6,False,PORCELAIN,phase=.09)
drum(S,FRONT,174.7,176,83,0,PORCELAIN)
drum(S,FRONT,175,180,76,1.8,PAPER)
bolts(S,FRONT,180,66,10,3.5,False,COOL)
drum(S,FRONT,180,182,38,0,PORCELAIN)
drum(S,FRONT,181,185,33,1)
drum(S,FRONT,184,188,13,0,PORCELAIN,PART,6)
drum(S,FRONT,188,189,6,0,STEEL,FINE,6)
for a in (.6,3.74):
    screw(S+180*FRONT+53*(X*cos(a)+Z*sin(a)),FRONT,5,True)
# Gas spring clevises and the polished compensation rod
g1=S-153*X-28*Z-26*Y
g2=S+292*L-125*R-26*Y
A=unit(g2-g1)
span=np.linalg.norm(g2-g1)
for p,offset in ((g1,60*X),(g2,58*R)):
    casting(p,FRONT,X,[(0,0,28),(offset@X,offset@Z,32)],-27,27,4)
    drum(p,FRONT,25,34,20,2,PORCELAIN)
    drum(p,FRONT,34,38,11,0,COOL,PART,6)
    drum(p,FRONT,38,40,6,0,PAPER,FINE)
lathe(g1,A,[(16,15),(29,15),(34,24),(40,27),(48,27),(48,25),
        (span-105,25),(span-105,28),(span-87,28),(span-85,26),
            (span-85,20),(span-79,20)],PAPER,SHELL)
drum(g1,A,span-79,span-13,13,0,COOL)
drum(g1,A,span-47,span-27,17,1)
for t in (54,span-112):
    drum(g1,A,t,t+5,26,0,COOL,FINE)
    drum(g1,A,t+9,t+11,25.5,0,PORCELAIN,FINE)

elbow=assembly('03  Elbow',E,link)
# A single enamelled joint cover
drum(E,FRONT,154,162,101,2)
drum(E,FRONT,161,167,96,2,PORCELAIN)
bolts(E,FRONT,167,86,14,4.3,False,PAPER,phase=.12)
drum(E,FRONT,166,171,76,1,STEEL)
drum(E,FRONT,170,181,73,2.6,TEAL,SHELL)
hoop(E,FRONT,181.2,65,1.2,TEAL,FINE)
bolts(E,FRONT,181,56,8,3.5,False,TEAL,PAPER,phase=pi/8)
drum(E,FRONT,180.8,184,46,1,TEAL)
drum(E,FRONT,184,185,12,0,TEAL,FINE)
drum(E,FRONT,185,186,5.8,0,TEAL,FINE,6)
# Elbow reduction drive and long upper casting
drum(E,FRONT,12,47,94,4,COOL)
drum(E,FRONT,24,33,96,1)
J=E+Y*48
casting(J,FRONT,D,[(0,0,103),(202,-13,77),(233,3,66)],-83,77,10,PAPER,SHELL)
drum(J,Y,72,98,94,5)
drum(J,Y,96,117,75,3,PORCELAIN)
# Axial motor housing behind the arm
m=J+117*Y+T*21
box(m+D*98,D,T,125,113,220,25,5,PAPER,SHELL)
box(m+D*211,D,T,122,110,28,22,4,PORCELAIN)
box(m+D*90+T*60,T,D,154,84,23,14,5)
for t in (5,23):
    box(m+D*t,D,T,129,117,7,24,1,PORCELAIN)
# Cover on front wall, inspection caps, oil plug
port=[(108,28,16),(209,26,14),(204,-31,13),(112,-44,15)]
casting(J,FRONT,D,port,75,81,1.7,PAPER,PART)
for x,y,r in port:
    screw(J+D*x-T*y+FRONT*81,FRONT,3.3)
for x in (139,182):
    p=J+x*D+10*T
    drum(p,FRONT,81,86,14,1.4,PORCELAIN)
    drum(p,FRONT,85,88,8,0,COOL,FINE,6)
# Top attachment pads follow the taper of the drive casing.
normal=unit(T+(26-13)/202*D)
rail=unit(D-normal*(normal@D))
for d in (91,178):
    p=J+normal*103+rail*d
    box(p,normal,rail,37,103,4,9,1,PAPER)
    for i in (-1,1):
        screw(p+normal*2+i*Y*38,normal,4.6,True)
# Top plate and a pair of routed cables with a protective conduit.
box(m+33*D+T*65,T,D,80,66,14,7,1.8)
for t in (1,65):
    for offset in (-25,25):
        screw(m+t*D+T*72+offset*Y,T,2.8)
# Shaft cross-section changes from a casting to a circular wrist spindle.
a=E+Y*17
box(a+D*273,D,T,140,133,66,32,7)
box(a+D*301,D,T,138,130,16,29,2,PORCELAIN)
drum(a,D,304,320,64,3)
drum(a,D,319,331,60,1,COOL)
drum(a,D,325,330,61,0,PAPER)
bolts(a,D,320,55,12,3.5)
box(a+T*54+287*D,T,D,73,84,45,12,4)
box(a+T*79+287*D,T,D,69,79,7,7,1.5,PORCELAIN)
for t in (261,313):
    for offset in (-31,31):
        screw(a+t*D+82.5*T+offset*Y,T,2.8)
for i in (0,1):
    r=10.7 if i==0 else 6.2
    p=gland(a+T*82.5+(283+i*14)*D+(-15+i*34)*Y,T,r+3)
    b=gland(m+(21+31*i)*D+T*72,T,r+3)
    hose([p,p+(130-i*20)*T,b+(70-i*14)*T,b],r,pitch=5.4 if not i else 0)

W=W+Y*17
run=np.linalg.norm(W-a)
roll=assembly('04  Forearm',a,elbow)
lathe(a,D,[(330,59),(333,63),(352,63),(355,60),(355,55),
           (392,52),(418,50),(421,47),(429,47)],PAPER,SHELL)
drum(a,D,360,369,55,1,PORCELAIN)
# Forked wrist yoke with recessed bearings
for n in (FRONT,Y):
    casting(W,n,-D,[(0,0,55),(81,0,42),(97,0,31)],31,63,4.5,PAPER,SHELL)
    drum(W,n,61,67,49,2,PORCELAIN)
    drum(W,n,67,73,39,2)
    bolts(W,n,73,32,8,2.8,False,PORCELAIN)
    drum(W,n,73,75,22,0,PORCELAIN)
    drum(W,n,75,78,11,1,PAPER)
    drum(W,n,78,79,5,0,RECESS,FINE,6)
    for i in (-1,1):
        screw(W-79*D+i*23*T+63*n,n,3.6,True)
box(W-80*D,D,T,81,95,46,17,4)
# Bearing lubrication fittings
for i in (-1,1):
    p=W-84*D+i*Y*63
    drum(p,Y*i,-1,2,10,0,PORCELAIN)
    drum(p,Y*i,2,5,6,0,COOL,PART,6)
pitch=assembly('05  Wrist',W,roll)
drum(W,FRONT,-32,32,49,3,PORCELAIN)
lathe(W,U,[(22,28),(50,32),(55,39),(62,39),(65,37),(65,32),(72,32)],PAPER,SHELL)
drum(W,U,69,75,34,1,STEEL)
tool=assembly('06  Tool flange',W+U*74,pitch)
drum(W,U,75,85,39,2)
drum(W,U,85,90,33,0,PORCELAIN)
drum(W,U,90,98,42,1)
bolts(W,U,98,36,10,2.8)
# A pneumatic parallel gripper with two replaceable step jaws
M=unit(.90*V-.435*Y)
N=np.cross(M,U)
G=W+U*98
box(G+U*6,U,M,69,54,12,6,1.5)
box(G+U*33,U,M,112,62,46,7,2,PAPER,SHELL)
box(G+U*58,U,M,119,65,10,4,1,PORCELAIN)
box(G+U*67,U,M,103,37,9,2,0,COOL)
for side in (-1,1):
    sideN=side*N
    box(G+34*U+31.5*sideN,sideN,M,98,32,2,4,0,PORCELAIN)
    for x in (-41,41):
        for h in (24,44):
            screw(G+x*M+32.5*sideN+h*U,sideN,2.3)
    for x in (-17,17):
        drum(G+x*M+34*U,sideN,32,35,7,0,COOL,PART,6)
        drum(G+x*M+34*U,sideN,35,37,3,0,INK,FINE)
    # Sliding carrier
    j=G+side*M*38
    box(j+U*70,U,M,33,48,15,2.5,1)
    box(j+U*81,U,M,27,43,9,2,1)
    for k in (-1,1):
        screw(j+U*70+24*k*N,k*N,3)
    # Jaw thickness and contact inserts
    for t in (91,106):
        screw(j+t*U+13*M*side,side*M,3.2)
    box(j+U*99,U,M,26,36,28,2.2,1,PAPER,SHELL)
    jj=j+side*M*3.5
    box(jj+U*133,U,M,15,27,49,2,1,PAPER,SHELL)
    for k in (-1,1):
        for t in (121,146):
            screw(jj+t*U+13.5*k*N,k*N,2.2)
    box(jj+U*139-9.5*M*side,U,M,5,24,34,1,0,COOL)
    for t in range(126,156,5):
        box(jj+t*U-12*M*side,U,M,1.8,22,1.45,.55,0,PORCELAIN,FINE)

# Short tool air lines between the wrist and the gripper manifold.
for i in (-1,1):
    p=gland(W-86*D-T*40+i*Y*13,-T,5.7)
    b=gland(G+56*M+(33-8*i)*U+13*i*N,M,5.6)
    hose([p,p-73*T+12*X,b+(81-12*i)*M,b],3.45,0,PORCELAIN)

flush()
print('Parts',serial,flush=True)
bpy.ops.render.render(write_still=True)
