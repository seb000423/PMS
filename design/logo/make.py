# 로고 만들기: trace.py가 public/assets/logo.png의 one을 외곽선(one.json)으로 바꾸고, 여기서 PMS(Newsreader ExtraBold, OFL)를 붙인다. 사이트는 M2를 쓴다.
# 필요한 것: numpy pillow potracer fonttools brotli, npm @fontsource/newsreader 글꼴 파일
import json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
o=json.load(open('one.json'));f=TTFont('f/fontsource-newsreader/package/files/newsreader-latin-800-normal.woff2');G=f.getGlyphSet();cm=f.getBestCmap()
bp=BoundsPen(G);G[cm[ord('M')]].draw(bp);cap=bp.bounds[3]
B=61.9  # 원래 로고 글자의 밑줄 위치
def word(t,x,base,h,track=0):
    s=h/cap;p=SVGPathPen(G,lambda v:f'{v:.2f}')
    for i,ch in enumerate(t):
        g=G[cm[ord(ch)]];b=BoundsPen(G);g.draw(b)
        if i==0:x-=b.bounds[0]*s
        g.draw(TransformPen(p,(s,0,0,-s,x,base)));end=x+b.bounds[2]*s;x+=(g.width+track)*s
    return p.getCommands(),end
one=f'<path fill="#1f1e1c" d="{o["k"]}"/><path fill="#006282" d="{o["t"]}"/>'
def save(n,w,h,body):open(n+'.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 {w+1:.1f} {h+2:.1f}">{body}</svg>')
# one과 PMS 사이(gap)와 PMS 글자 사이(tr)
for n,gap,tr in (('M1',22,45),('M2',30,60),('M3',40,80)):
    d,e=word('PMS',223+gap,B,31.5,tr);save(n,e+1,65,one+f'<path fill="#1f1e1c" d="{d}"/>');print(n,round(e))
