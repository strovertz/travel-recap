import cairosvg
from PIL import Image
def circle(cx,cy,r):
    pts=set();x,y,d=r,0,1-r
    while x>=y:
        for a,b in [(x,y),(y,x),(-y,x),(-x,y),(-x,-y),(-y,-x),(y,-x),(x,-y)]:pts.add((cx+a,cy+b))
        y+=1
        if d<0:d+=2*y+1
        else:x-=1;d+=2*(y-x)+1
    return pts
G=[['.']*16 for _ in range(16)]
for (i,j) in circle(6,10,5):G[j][i]='o'
# strands: two parallel diagonals "/" + one crossing arc
for i,j in [(3,13),(4,12),(5,11),(6,10),(7,9),(8,8),(9,7)]:G[j][i]='s'
for i,j in [(5,14),(6,13),(7,12),(8,11),(9,10),(10,9),(11,8)]:G[j][i]='s'
for i,j in [(2,9),(3,8),(4,8),(5,7),(6,7)] :G[j][i]='s'
# trail + plane
for i,j in [(10,5),(11,4)]:G[j][i]='t'
P=["..X..","..XX.","XXXXX","..XX.","..X.."]
for jj,row in enumerate(P):
    for ii,c in enumerate(row):
        if c=='X':G[jj][11+ii]='X'
ART=[''.join(r) for r in G]
print('\n'.join(ART))
def svg(theme='light',bg=True):
    ink='#0b0b10' if theme=='light' else '#e7f2ec';acc='#00a862' if theme=='light' else '#2fd68b';b='#ffffff' if theme=='light' else '#07130d'
    o=[f'<rect width="16" height="16" fill="{b}"/>'] if bg else []
    for j,row in enumerate(ART):
        for i,c in enumerate(row):
            if c in 'oX':o.append(f'<rect x="{i}" y="{j}" width="1" height="1" fill="{ink}"/>')
            elif c in 'st':o.append(f'<rect x="{i}" y="{j}" width="1" height="1" fill="{acc}"{" opacity=\".7\"" if c=="t" else ""}/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges">{"".join(o)}</svg>'
for t in ['light','dark']:
    open(f'f_{t}.svg','w').write(svg(t))
    for px in (16,32,64,180): cairosvg.svg2png(url=f'f_{t}.svg',write_to=f'f_{t}_{px}.png',output_width=px,output_height=px)
b=Image.new('RGB',(600,200),'#cccccc');x=10
for t in ['light','dark']:
    for px in (16,32,64): b.paste(Image.open(f'f_{t}_{px}.png'),(x,10));x+=px+14
    b.paste(Image.open(f'f_{t}_16.png').resize((160,160),Image.NEAREST),(x,10));x+=176
b.save('favcmp3.png')
