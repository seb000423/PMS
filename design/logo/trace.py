import numpy as np,potrace
from PIL import Image
from PIL import ImageOps,ImageFilter
P=4
im=ImageOps.expand(Image.open("public/assets/logo.png").convert("RGBA").crop((0,0,226,65)),P,(0,0,0,0));S=16
W,H=im.size
big=np.asarray(im.resize((W*S,H*S),Image.BICUBIC)).astype(float)
sm=np.asarray(im.split()[3].resize((W*S,H*S),Image.BICUBIC).filter(ImageFilter.GaussianBlur(S*.32)))
a=np.asarray(im).astype(float);al=a[:,:,3];print('alpha',al.min(),al.max())
teal=(big[:,:,2]-big[:,:,0]>40)&(big[:,:,3]>10)
mask=sm>120
x=lambda p:f'{p.x/S-P:.2f} {p.y/S-P:.2f}'
def svg(m):
    pl=potrace.Bitmap(~m).trace(turdsize=200,alphamax=1.0,opttolerance=.6);d=''
    for c in pl:
        d+='M'+x(c.start_point)
        for s in c.segments:
            d+=('L'+x(s.c)+'L'+x(s.end_point)) if s.is_corner else ('C'+x(s.c1)+' '+x(s.c2)+' '+x(s.end_point))
        d+='Z'
    return d
xs=np.where(teal.any(0))[0];print(xs.min()/S,xs.max()/S)
k,t=svg(mask&~teal),svg(mask&teal);print(len(k),len(t))
import json;json.dump({'k':k,'t':t},open('one.json','w'))
