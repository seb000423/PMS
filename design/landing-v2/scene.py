import bpy,sys,math,random
from mathutils import Vector
which,out,scale,spp=sys.argv[1],sys.argv[2],float(sys.argv[3]),int(sys.argv[4])
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene;S.render.engine='CYCLES';S.cycles.samples=spp;S.cycles.use_denoising=True;S.cycles.max_bounces=6
S.view_settings.view_transform='Standard'
S.view_settings.look='None'
def lin(h): 
    f=lambda v:v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
    return tuple(f(int(h[i:i+2],16)/255) for i in(1,3,5))+(1,)
def mat(n,c,rough=.55,spec=.35):
    m=bpy.data.materials.new(n);m.use_nodes=True;b=m.node_tree.nodes['Principled BSDF'];b.inputs['Base Color'].default_value=lin(c);b.inputs['Roughness'].default_value=rough;b.inputs['Specular IOR Level'].default_value=spec;return m
def box(x,y,w,d,h,m,r=.09,z=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x+w/2,y+d/2,z+h/2));o=bpy.context.object;o.scale=(w,d,h);bpy.ops.object.transform_apply(scale=True)
    b=o.modifiers.new('b','BEVEL');b.width=r;b.segments=8;o.data.materials.append(m)
    for p in o.data.polygons:p.use_smooth=True
    w_=o.modifiers.new('n','WEIGHTED_NORMAL');return o
def area(loc,to,size,e,c=(1,1,1)):
    l=bpy.data.lights.new('a','AREA');l.size=size;l.energy=e;l.color=c;o=bpy.data.objects.new('a',l);o.location=loc;o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler();S.collection.objects.link(o)
def world(c,s):
    w=bpy.data.worlds.new('w');S.world=w;w.use_nodes=True;b=w.node_tree.nodes['Background'];b.inputs[0].default_value=lin(c);b.inputs[1].default_value=s
cam=bpy.data.cameras.new('c');co=bpy.data.objects.new('c',cam);S.collection.objects.link(co);S.camera=co
def look(loc,to):co.location=loc;co.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
random.seed(7)
# (줄, 시작, 길이, 높이) : 위에서 아래로 이어지는 간트
if which=='A':
    S.render.resolution_x,S.render.resolution_y=int(2880*scale),int(1800*scale)
    white,soft,teal=mat('w','#ececea',.5,.3),mat('s','#cfd8da',.5,.3),mat('t','#00627f',.35,.5)
    bpy.ops.mesh.primitive_plane_add(size=400);bpy.context.object.data.materials.append(mat('p','#e9e9e7',.9,.1))
    for r in range(-9,13):
        x=-4+r*1.05+random.uniform(-1.2,1.2)
        while x<34:
            w=random.choice([1.6,2.4,3.4,4.8,6.2]);one=(r==3 and not S.get('done') and x>1.5)
            if one:S['done']=1;w=6.4
            if one or random.random()<.8: box(x,-r*1.45,w,.95,1.05 if one else random.choice([.4,.4,.62]),teal if one else (soft if random.random()<.22 else white),.09)
            x+=w+random.choice([.35,.35,1.1,2.])
    cam.type='ORTHO';cam.ortho_scale=25;look((0-20,-4-27,30),(0,-4,0));cam.shift_x=-.17;cam.shift_y=0
    world('#f4f8fa',.52)
    l=bpy.data.lights.new('s','SUN');l.energy=2.9;l.angle=.16;l.color=(1,.975,.94);o=bpy.data.objects.new('s',l);o.rotation_euler=(Vector((0,0,0))-Vector((-9,7,8.5))).to_track_quat('-Z','Y').to_euler();S.collection.objects.link(o)
else:
    S.render.resolution_x,S.render.resolution_y=int(1640*scale),int(1800*scale)
    base=mat('b','#0a5a73',.62,.25);hi=mat('h','#0d6985',.5,.3);pale=mat('w','#eef2f2',.5,.3)
    bpy.ops.mesh.primitive_plane_add(size=200);bpy.context.object.data.materials.append(base)
    x0=-7
    for r in range(-9,10):
        x=x0+random.uniform(-3,1)
        while x<9:
            w=random.choice([1.4,2.2,3.1,4.4,5.6]);
            if random.random()<.72 or r==1:
                one=(r==1 and x>-4 and not S.get('done'))
                if one:w=4.4
                if one:S['done']=1
                box(x,r*1.02,w,.62,.34 if not one else .5,pale if one else (hi if random.random()<.35 else base),.1)
            x+=w+random.choice([.5,.9,1.6])
    cam.type='ORTHO';cam.ortho_scale=13.5;look((0,-.01,30),(0,0,0));co.rotation_euler[2]=0
    world('#cfe6ee',.33);area((-22,12,9),(0,0,0),3,5200,(1,.96,.9))
S.render.image_settings.file_format='PNG';S.render.filepath=out;bpy.ops.render.render(write_still=True)
