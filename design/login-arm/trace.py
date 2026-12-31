import numpy as np,json
from PIL import Image
from skimage.morphology import skeletonize
from skimage.measure import approximate_polygon
im=Image.open('design/login-arm/manipulator.png');print(im.size,im.mode)
rgb=im.convert('RGBA');bg=Image.new('RGBA',im.size,'white');bg.alpha_composite(rgb);a=np.asarray(bg.convert('RGB')).astype(int)
bg.convert('RGB').save('public/assets/login-arm.webp',quality=88,method=6)
g=a.sum(2)/3; teal=(a[:,:,2]-a[:,:,0]>60)
ink=((g<178)&~teal)|(teal&(g>150))
# 어두운 면은 테두리만 남도록 가는 선만 고른다
sk=skeletonize(ink);H,W=sk.shape
P=set(map(tuple,np.argwhere(sk)))
N=[(-1,0),(1,0),(0,-1),(0,1),(-1,-1),(-1,1),(1,-1),(1,1)]
nb=lambda p:[(p[0]+d[0],p[1]+d[1]) for d in N if (p[0]+d[0],p[1]+d[1]) in P]
paths=[];left=set(P)
def walk(s):
    path=[s];left.discard(s);d=None;p=s
    while True:
        c=[q for q in nb(p) if q in left]
        if not c:break
        if d is not None:c.sort(key=lambda q:-((q[0]-p[0])*d[0]+(q[1]-p[1])*d[1])/np.hypot(q[0]-p[0],q[1]-p[1]))
        q=c[0];left.discard(q);path.append(q);b=path[max(0,len(path)-7)];d=((q[0]-b[0]),(q[1]-b[1]));p=q
    return path
for s in sorted([p for p in P if len(nb(p))==1])+sorted(P):
    if s in left:paths.append(walk(s))
print(len(paths),sum(map(len,paths)))
# 팔의 뼈대를 따라 순서를 정한다: 바닥, 어깨, 팔꿈치, 손목, 집게
S=W/900;B=np.array([(900,510),(712,620),(306,755),(330,480),(390,255),(480,190),(620,150)])*S
seg=np.linalg.norm(np.diff(B,axis=0),axis=1);cum=np.r_[0,np.cumsum(seg)]
def at(p):
    best=(1e9,0)
    for i in range(len(seg)):
        v=B[i+1]-B[i];t=np.clip(np.dot(np.array(p)-B[i],v)/np.dot(v,v),0,1);d=np.linalg.norm(B[i]+t*v-p)
        if d<best[0]:best=(d,(cum[i]+t*seg[i])/cum[-1])
    return best[1]
out=[]
for p in paths:
    if len(p)<4:continue
    q=approximate_polygon(np.array(p,float),1.2);k=at(np.mean(q,axis=0))
    if at(p[-1])<at(p[0]):q=q[::-1]
    out.append((round(k,3),[int(v) for y,x in q for v in (x,y)]))
out.sort(key=lambda o:o[0])
json.dump({'w':W,'h':H,'paths':out},open('public/assets/login-arm.json','w'),separators=(',',':'))
print(len(out))
