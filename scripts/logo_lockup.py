from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import importlib.util,math,cairosvg
spec=importlib.util.spec_from_file_location('g','gen7.py');g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
def text_path(fontfile,text,size,x0,base,track=0):
    f=TTFont(fontfile);gs=f.getGlyphSet();cmap=f.getBestCmap();upm=f['head'].unitsPerEm;sc=size/upm;x=x0;ds=[]
    for ch in text:
        gn=cmap[ord(ch)];pen=SVGPathPen(gs);tp=TransformPen(pen,(sc,0,0,-sc,x,base));gs[gn].draw(tp);ds.append(pen.getCommands());x+=gs[gn].width*sc+track
    return ' '.join(ds),x
F6='sg/package/files/space-grotesk-latin-600-normal.woff';F5='sg/package/files/space-grotesk-latin-500-normal.woff'
M=g.BIG()
def symbol_g(theme,scale,ox,oy):
    s=g.svg(M,theme=theme,px=1,bgfill=False);inner=s[s.index('>')+1:s.rindex('</svg>')]
    return f'<g transform="translate({ox} {oy}) scale({scale})" shape-rendering="crispEdges">{inner}</g>'
def lockup(theme='light',bg=True):
    ink='#0b0b10' if theme=='light' else '#e7f2ec';mut='#5d636a' if theme=='light' else '#88a597';b='#ffffff' if theme=='light' else '#07130d'
    H=200;sym=symbol_g(theme,H/48*.9,20,10)
    d1,x1=text_path(F6,'travel',112,220,138,-2)
    d2,x2=text_path(F5,'.spoolnet.dev',44,x1+6,138,0)
    W=int(x2+36)
    bgr=f'<rect width="{W}" height="{H}" fill="{b}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">{bgr}{sym}<path d="{d1}" fill="{ink}"/><path d="{d2}" fill="{mut}"/></svg>'
def symbol_file(theme,bg):
    return g.svg(M,theme=theme,px=10,bgfill=bg)
for t in ['light','dark']:
    open(f'out_lockup_{t}.svg','w').write(lockup(t));cairosvg.svg2png(url=f'out_lockup_{t}.svg',write_to=f'out_lockup_{t}.png',scale=2)
