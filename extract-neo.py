"""Extract static stage scenery and collision segments for neo.html.
Run with Python 3 from the Kestrel directory. No external modules required.
"""
import base64
import json
import pathlib
import struct
import zlib

root=pathlib.Path('thexder-neo')
f=next(root.glob('*.cso')).open('rb')
_,_,size,b,v,align=struct.unpack('<4sIQIBB2x',f.read(24))
ix=struct.unpack('<%dI'%(size//b+1),f.read(4*(size//b+1)))

# Read individual logical sectors without expanding the whole disc image.
def sector(i):
 p=(ix[i]&0x7fffffff)<<align
 f.seek(p)
 return f.read(b) if ix[i]>>31 else zlib.decompress(f.read(((ix[i+1]&0x7fffffff)<<align)-p),-15)
def read(i,n):return b''.join(sector(j) for j in range(i,i+(n+b-1)//b))[:n]
def u(d,i=0):return struct.unpack_from('<I',d,i)[0]
files={}

# Follow the ISO directory records from the primary volume descriptor.
def walk(r,path):
 d=read(u(r,2),u(r,10));i=0
 while i<len(d):
  if not d[i]: i+=b-i%b;continue
  t=d[i:i+d[i]];i+=len(t);name=t[33:33+t[32]]
  if name in [b'\0',b'\1']:continue
  p=path+'/'+name.decode().split(';')[0]
  if t[25]&2:walk(t,p)
  else:files[p]=(u(t,2),u(t,10))
walk(sector(16)[156:],'')
def arc(d):
 pos=[u(d,48+4*i) for i in range(u(d,8))]+[len(d)]
 return [d[a:b] for a,b in zip(pos,pos[1:])]


# GMO chunks store byte offsets relative to their parent.
def chunks(d,o):
 i=o+u(d,o+8);end=o+u(d,o+4)
 while i<end:
  t,h=struct.unpack_from('<HH',d,i)
  n=u(d,i+4)
  if not n or n>end-i:break
  yield (t,i,n)
  i+=n


def h(d,i):return struct.unpack_from('<H',d,i)[0]
def texture(d,p):
 # GIM images store palettes and pixel indices in separate sibling blocks.
 blocks={}
 while p<len(d) and h(d,p) in (4,5):
  blocks[h(d,p)]=p
  p+=u(d,p+4)
 image=blocks[4]
 w,height=struct.unpack_from('<HH',d,image+24)
 pal=blocks[5]
 fmt=h(d,pal+20)
 colors=[]
 bits=[(5,6,5,0),(5,5,5,1),(4,4,4,4),(8,8,8,8)][fmt]
 for i in range(256):
  v=h(d,pal+80+i*2) if fmt!=3 else u(d,pal+80+i*4)
  rgba=[]
  for count in bits:
   mask=(1<<count)-1
   rgba.append(round(255*(v&mask)/mask) if count else 255)
   v>>=count
  colors.append(bytes(rgba))
 assert h(d,image+20)==5
 start=image+80
 # PSP swizzle order is 16 bytes across by eight rows down.
 pixels=b''.join(colors[d[start+((y//8)*w*8+(x//16)*128+y%8*16+x%16 if h(d,image+22) else y*w+x)]] for y in range(height) for x in range(w))
 return [w,height,base64.b64encode(pixels).decode()]


# Decode geometry, materials and texture layers for the static stage.
def model(d, shared=None):
 textures=[];materials=[];nodes=[];parts=[]
 for t,i,n in chunks(d,64):
  if t==0x8015: center=struct.unpack_from('<6f',d,i+12)
  elif t==4:
   parent=-1;shift=(0,0,0);part=None;rotation=(0,0,0,1);scale=(1,1,1)
   for k,p,l in chunks(d,i):
    if k==0x8041:parent=u(d,p+8)&4095
    if k==0x8048:shift=struct.unpack_from('<3f',d,p+8)
    if k==0x804b:rotation=struct.unpack_from('<4f',d,p+8)
    if k==0x804c:scale=struct.unpack_from('<3f',d,p+8)
    if k==0x804e:part=u(d,p+8)&4095
   nodes.append((parent,shift,part,rotation,scale))
  elif t==10:
   image=d.find(b'MIG.',i,i+n)
   if image>=0:
    textures.append(texture(d,image+48))
   else:
    # Enemy cores refer to GIM images in the common subarchive.
    ref=i+u(d,i+8)+8
    textures.append(shared[d[ref:i+n].split(bytes(1))[0]])
  elif t==8:
   tex=-1
   for k,p,l in chunks(d,i):
    if k==9:
     for code,r,_ in chunks(d,p):
      if code==0x8091:tex=u(d,r+8)&4095
   materials.append(tex)
  elif t==5:
   name=d[i+16:i+u(d,i+8)].split(b'\0')[0].decode('ascii','replace')
   arrays=[];draws=[]
   for k,p,l in chunks(d,i):
    if k==7:
     header=p+h(d,p+2);stride=d[header+3]
     vertices=[]
     for r in range(header+16,header+16+stride*u(d,header+4),stride):
      if shared is not None:
       # Weights precede UVs on skinned models. Use the unanimated bind pose.
       uv=struct.unpack_from('<2f',d,r+stride-28)
       xyz=struct.unpack_from('<3f',d,r+stride-12)
       vertices.extend(round(v,4) for v in xyz)
      else:
       uv=struct.unpack_from('<2f',d,r)
       xyz=struct.unpack_from('<3h',d,r+stride-6)
       vertices.extend([round(center[j]+v*center[j+3]/32768,3) for j,v in enumerate(xyz)])
      vertices.extend([round(v,5) for v in uv])
      vertices.extend(d[r+8:r+12] if stride==24 else [255]*4)
     arrays.append(vertices)
    elif k==6:
     for code,r,_ in chunks(d,p):
      if code==0x8061:mat=u(d,r+8)&4095
      if code==0x8066:
       buf,primitive,count,repeats,start=struct.unpack_from('<5I',d,r+8)
       indices=[]
       for block in range(repeats):
        for j in range(start,start+count-2,1 if primitive==260 else 3):
         indices.extend([j,j+1,j+2] if primitive==259 or (j-start)%2==0 else [j+1,j,j+2])
        start+=count
       draws.append([buf&4095,mat,indices])
   parts.append(dict(name=name,arrays=arrays,draws=draws))
 # Resolve bind-pose translations through the node hierarchy.
 for parent,shift,part,rotation,scale in nodes:
  if part is None:continue
  obj=parts[part]
  chain=[[shift,rotation,scale]]
  while parent>=0:
   parent,delta,_,rot,size=nodes[parent]
   chain.append([delta,rot,size])
   shift=[a+b for a,b in zip(shift,delta)]
  if shared is not None:obj['chain']=chain[::-1]
  else:obj['shift']=[round(v,3) for v in shift]
  for buf,mat,indices in obj['draws']:
   assert max(indices)<len(obj['arrays'][buf])//9
   assert mat<len(materials)
 return dict(parts=parts,textures=textures,materials=materials)

# The GCOL point table is followed by 12-byte segment records.
out=root/'viewer'
out.mkdir(exist_ok=True)
# Each nested PAC starts after a 32-byte resource header.
packs=arc(read(*files['/PSP_GAME/USRDIR/enemy/enemy.pac']))
shared={('en_core%d.tga'%i).encode():texture(img,80)
        for i,img in enumerate(arc(packs[0][32:])[:3],1)}
def enemy_rig(d,asset):
 # Keep the complete hierarchy. Animated joints may not have meshes of their own.
 nodes=[]
 parts=[]
 tracks=[]
 for kind,i,n in chunks(d,64):
  if kind==4:
   node=dict(parent=-1,pos=[0,0,0],rot=[0,0,0,1],scale=[1,1,1])
   for code,p,l in chunks(d,i):
    if code==0x8041:node['parent']=h(d,p+8)&4095
    if code==0x8048:node['pos']=struct.unpack_from('<3f',d,p+8)
    if code==0x804b:node['rot']=struct.unpack_from('<4f',d,p+8)
    if code==0x804c:node['scale']=struct.unpack_from('<3f',d,p+8)
    if code==0x804e:asset['parts'][h(d,p+8)&4095]['node']=len(nodes)
    if code==0x8044:node['bones']=[u(d,p+12+4*j)&4095 for j in range(u(d,p+8))]
    if code==0x8045:node['inverse']=[struct.unpack_from('<16f',d,p+12+64*j) for j in range(u(d,p+8))]
   assert node['parent']<len(nodes)
   nodes.append(node)
  elif kind==5:
   part=asset['parts'][len(parts)]
   parts.append(part)
   weights=[];palette={}
   for code,p,l in chunks(d,i):
    if code==6:
     # Each draw can use a different subset of the skeleton.
     subset=None
     for cmd,r,_ in chunks(d,p):
      if cmd==0x8062:subset=[u(d,r+12+4*j) for j in range(u(d,r+8))]
      if cmd==0x8066:palette[h(d,r+8)&4095]=subset
    if code==7:
     start=p+h(d,p+2)
     stride=d[start+3]
     rows=[]
     if stride>28:
      count=1+((u(d,start)>>14)&7)
      for r in range(start+16,start+16+stride*u(d,start+4),stride):
       rows.append(struct.unpack_from('<%dH'%count,d,r))
     weights.append(rows)
   if any(weights):
    part['skin']=[]
    for buf,rows in enumerate(weights):
     subset=palette.get(buf)
     part['skin'].append([[[subset[j] if subset else j,round(v/sum(row),6)]
                            for j,v in enumerate(row) if v] for row in rows])
  elif kind==11:
   seq=list(chunks(d,i))
   curves=[p for code,p,l in seq if code==12]
   rate=next(struct.unpack_from('<f',d,p+8)[0] for code,p,l in seq if code==0x80b2)
   end=next(struct.unpack_from('<f',d,p+12)[0] for code,p,l in seq if code==0x80b1)
   for code,p,l in seq:
    if code!=0x80b3:continue
    curve=curves[h(d,p+20)&4095]
    start=curve+h(d,curve+2)
    interp,size,count=struct.unpack_from('<III',d,start)
    frames=[struct.unpack_from('<%df'%(size+1),d,start+16+j*4*(size+1)) for j in range(count)]
    tracks.append(dict(target=h(d,p+8)&4095,code=h(d,p+12),step=(interp==0),frames=frames))
   asset.update(rate=rate,duration=end+1)
 asset.update(nodes=nodes,tracks=tracks)

models={}
for pack in packs:
 name=pack[48:80].split(bytes(1))[0].decode()
 if not name.startswith('en'):continue
 key=int(name[2:4])
 raw=arc(pack[32:])[0]
 models[key]=model(raw,shared)
 enemy_rig(raw,models[key])
(out/'enemies.json').write_text(json.dumps(models,separators=(',',':')))

# Boss coordinates aren't identified in EPO, so keep these in the model inspector.
props={'door':model(arc(read(*files['/PSP_GAME/USRDIR/stage/shutter.pac']))[0])}
for pack in packs:
 name=pack[48:80].split(bytes(1))[0].decode()
 if name.startswith('boss'):
  props[name[:-4]]=model(arc(pack[32:])[0],shared)
(out/'props.json').write_text(json.dumps(props,separators=(',',':')))

def motion(mesh,anim):
 # GMO animation channels refer to nodes or materials by ordinal.
 names={t:[mesh[i+16:i+u(mesh,i+8)].split(bytes(1))[0].decode()
           for k,i,n in chunks(mesh,64) if k==t] for t in (4,8)}
 tracks=[]
 for t,i,n in chunks(anim,64):
  if t!=11:continue
  seq=list(chunks(anim,i))
  curves=[p for k,p,l in seq if k==12]
  rate=next(struct.unpack_from('<f',anim,p+8)[0] for k,p,l in seq if k==0x80b2)
  for k,p,l in seq:
   if k!=0x80b3:continue
   code=h(anim,p+12)
   if code not in (75,72,152):continue
   node=h(anim,p+8)&4095
   target=names[8 if code==152 else 4][node]
   curve=curves[h(anim,p+20)&4095]
   start=curve+h(anim,curve+2)
   size,count=struct.unpack_from('<II',anim,start+4)
   frames=[struct.unpack_from('<%df'%(size+1),anim,start+16+j*4*(size+1)) for j in range(count)]
   tracks.append(dict(target=target,material=node,code=code,rate=rate,frames=frames))
 return tracks

def spawns(epo):
 # Single-player EPO packs type, signed 11-bit Y and unsigned 13-bit X.
 # Type 128 contains horizontal damage spans. The next table has
 # an extra parameter per placement, including stage-specific blocks.
 count,spans,extra=struct.unpack_from('<3I',epo,40)
 offsets=list(range(64,64+count*4,4))
 base=64+count*4+spans*8
 hazards=[]
 for v,length in struct.iter_unpack('<II',epo[64+count*4:base]):
  assert (v&255)==128
  hazards.append([v>>19,((v>>8)+1024)%2048-1024,length])
 offsets.extend(range(base,base+extra*8,8))
 result=[]
 for offset in offsets:
  v=u(epo,offset)
  result.append([v&255,v>>19,((v>>8)+1024)%2048-1024])
 return result,hazards

index=[]
for path,loc in files.items():
 if '/stage/stage_' not in path:continue
 num=path[-6:-4]
 data=arc(read(*loc))
 col=next(d for d in data if d[32:36]==b'GCOL')
 seg=48+u(col,52)
 points=list(struct.iter_unpack('<ff',col[64:seg]))
 lines=[]
 for i in range(u(col,seg+12)):
  x,y=struct.unpack_from('<HH',col,seg+16+12*i)
  lines.extend(points[x]+points[y])
 grid=next(d for d in data if len(d)>40 and h(d,34)==44)
 width=h(grid,32)*8
 art=data[0][32:36]==b'OMG.'
 result=model(data[0]) if art else {}
 epo=data[data.index(col)+1]
 placements,hazards=spawns(epo)
 # Only the exit aperture is known. Preview the shared shutter inside it.
 # A side passage also reaches the boundary in stage 13.
 ends=sorted(y for x,y in points if x==width)
 exit_y,= [lo+12 for lo,hi in zip(ends,ends[1:]) if hi-lo==24]
 result.update(hazards=hazards,exit=[width-320,exit_y],
               blocks=[model(d) for d in data[7:]] if art else [],
               tracks=motion(data[0],data[1]) if art else [])
 assert all(0<=x<=width and -176<=y<=176 for kind,x,y in placements)
 result.update(lines=lines,width=width,spawns=placements)
 (out/(num+'.json')).write_text(json.dumps(result,separators=(',',':')))
 index.append(dict(num=num,width=width,art=art))
 print(num,len(lines)//4,len(result.get('parts',[])))
(out/'index.json').write_text(json.dumps(index))

