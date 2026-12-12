import math,json,subprocess,sys
def bres(a,b):
    (x0,y0),(x1,y1)=a,b;dx=abs(x1-x0);dy=-abs(y1-y0);sx=1 if x0<x1 else -1;sy=1 if y0<y1 else -1;e=dx+dy;out=[]
    while True:
        out.append((x0,y0))
        if (x0,y0)==(x1,y1):break
        e2=2*e
        if e2>=dy:e+=dy;x0+=sx
        if e2<=dx:e+=dx;y0+=sy
    return out
PLANES={5:['..X..','..XX.','XXXXX','..XX.','..X..'],7:["...X...","...XX..","X..XXX.","XXXXXXX","X..XXX.","...XX..","...X..."],
        9:["....X....","....XX...","....XXX..","X...XXXX.","XXXXXXXXX","X...XXXX.","....XXX..","....XX...","....X...."]}
def make(N,CX,CY,R,strands,trail,plane,pxy,rot=(42,-4)):
    LAND=set(map(tuple,json.loads(subprocess.check_output(['node','mask.js',str(N),str(CX),str(CY),str(R-0.8),str(rot[0]),str(rot[1])]))))
    on={}
    for j in range(N):
        for i in range(N):
            x,y=i+.5-CX,j+.5-CY;d=math.hypot(x,y)
            if d>R+.05:continue
            on[(i,j)]='o' if d>R-1.0 else ('l' if (i,j) in LAND else 'w')
    for phi,b,part in strands:
        a=math.radians(phi);bb=R*b;prev=None
        for k in range(361):
            t=2*math.pi*k/360
            if part and not (part[0]<=t<=part[1]):prev=None;continue
            u=(R-2.0)*math.cos(t);v=bb*math.sin(t)
            c=(round(u*math.cos(a)-v*math.sin(a)+CX-.5),round(u*math.sin(a)+v*math.cos(a)+CY-.5))
            if prev and prev!=c:
                for q in bres(prev,c):
                    if on.get(q) in('l','w'):on[q]='s'
            prev=c
    return dict(N=N,on=on,trail=trail,plane=PLANES[plane],pxy=pxy)
def svg(m,theme='light',px=10,bgfill=True,mono=False):
    ink='#0b0b10' if theme=='light' else '#e7f2ec';acc='#00a862' if theme=='light' else '#2fd68b';bg='#ffffff' if theme=='light' else '#07130d'
    if mono: acc=ink
    N=m['N'];o=[]
    for (i,j),k in m['on'].items():
        if k=='o':o.append(f'<rect x="{i}" y="{j}" width="1" height="1" fill="{ink}"/>')
        elif k=='s':o.append(f'<rect x="{i}" y="{j}" width="1" height="1" fill="{acc}"/>')
        elif k=='l':o.append(f'<rect x="{i+.18}" y="{j+.18}" width=".64" height=".64" fill="{ink}" opacity=".62"/>')
        else:o.append(f'<rect x="{i+.4}" y="{j+.4}" width=".2" height=".2" fill="{ink}" opacity=".22"/>')
    for (i,j),op in m['trail']:o.append(f'<rect x="{i}" y="{j}" width="1" height="1" fill="{acc}" opacity="{op}"/>')
    ox,oy=m['pxy']
    for jj,row in enumerate(m['plane']):
        for ii,ch in enumerate(row):
            if ch=='X':o.append(f'<rect x="{ox+ii}" y="{oy+jj}" width="1" height="1" fill="{ink}"/>')
    b=f'<rect width="{N}" height="{N}" fill="{bg}"/>' if bgfill else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" width="{N*px}" height="{N*px}" shape-rendering="crispEdges">{b}{"".join(o)}</svg>'
BIG=lambda:make(48,19.5,28.5,17.6,[(-35,.2,None),(-35,.56,None),(55,.42,(math.pi*.02,math.pi*.98))],
   [((31,15),1),((32,14),1),((33,13),1),((34,11),.75),((34,10),.75),((35,8),.5)],9,(36,1))
if __name__=='__main__':
    import cairosvg
    from PIL import Image
    m=BIG()
    for t in ['light','dark']:
        open(f'z_{t}.svg','w').write(svg(m,theme=t));cairosvg.svg2png(url=f'z_{t}.svg',write_to=f'z_{t}.png',output_width=480,output_height=480)
    g=Image.new('RGB',(960,480),'white');g.paste(Image.open('z_light.png'),(0,0));g.paste(Image.open('z_dark.png'),(480,0));g.save('cmp7.png')
