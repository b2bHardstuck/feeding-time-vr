import bpy,bmesh,math,random
from mathutils import Vector,noise,Matrix
random.seed(4)
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(n):
    return bpy.data.materials.get(n) or bpy.data.materials.new(n)
def obj(name,bm,m,parent=None,smooth=True):
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free()
    me.materials.append(mat(m))
    for p in me.polygons:p.use_smooth=smooth
    uv=me.uv_layers.new()
    for p in me.polygons:
        n=p.normal;a=max(range(3),key=lambda i:abs(n[i]))
        for li in p.loop_indices:
            c=me.vertices[me.loops[li].vertex_index].co
            u,v=[(c.y,c.z),(c.x,c.z),(c.x,c.y)][a];uv.data[li].uv=(u/0.6,v/0.6)
    o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o)
    if parent:o.parent=parent
    return o
def empty(n,loc=(0,0,0)):
    o=bpy.data.objects.new(n,None);o.location=loc;bpy.context.collection.objects.link(o);return o
def ell(c,r,seg=48,ring=32,keep=None,holes=0,thick=0,dent=0,seed=0):
    bm=bmesh.new();bmesh.ops.create_uvsphere(bm,u_segments=seg,v_segments=ring,radius=1)
    for v in bm.verts:
        k=1+dent*noise.noise(v.co*3.1+Vector((seed,0,0)))
        v.co=Vector((v.co.x*r[0]*k,v.co.y*r[1]*k,v.co.z*r[2]*k))+Vector(c)
    dead=[]
    for f in bm.faces:
        p=f.calc_center_median()
        if keep and not keep(p-Vector(c)):dead.append(f)
        elif holes and noise.noise(p*5.5+Vector((seed,3,1)))+.35*noise.noise(p*17)>holes:dead.append(f)
    bmesh.ops.delete(bm,geom=dead,context='FACES')
    if thick:
        bm.normal_update();bmesh.ops.solidify(bm,geom=bm.faces[:],thickness=thick)
    bm.normal_update();return bm
def tube(pts,r,sides=8,r2=None,cap=True):
    bm=bmesh.new();rings=[];pts=[Vector(p) for p in pts]
    for i,p in enumerate(pts):
        d=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
        a=d.orthogonal().normalized();b=d.cross(a)
        rr=r if r2 is None else r+(r2-r)*i/(len(pts)-1)
        rings.append([bm.verts.new(p+(a*math.cos(t)+b*math.sin(t))*rr) for t in [k/sides*math.tau for k in range(sides)]])
    for i in range(len(rings)-1):
        for k in range(sides):
            bm.faces.new((rings[i][k],rings[i][(k+1)%sides],rings[i+1][(k+1)%sides],rings[i+1][k]))
    if cap:
        bm.faces.new(rings[0][::-1]);bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces);return bm
def bez(a,b,c,n=10):
    a,b,c=map(Vector,(a,b,c));return [a.lerp(b,t).lerp(b.lerp(c,t),t) for t in [i/n for i in range(n+1)]]
def torus(c,R,r,axis='Z',n=32):
    pts=[]
    for i in range(n+1):
        t=i/n*math.tau;a,b=R*math.cos(t),R*math.sin(t)
        v={'Z':(a,b,0),'Y':(a,0,b),'X':(0,a,b)}[axis];pts.append(Vector(c)+Vector(v))
    return tube(pts,r,8,cap=False)
def box(c,s,bev=0):
    bm=bmesh.new();bmesh.ops.create_cube(bm,size=1)
    for v in bm.verts:v.co=Vector((v.co.x*s[0],v.co.y*s[1],v.co.z*s[2]))+Vector(c)
    if bev:bmesh.ops.bevel(bm,geom=bm.edges[:],offset=bev,segments=3,affect='EDGES',profile=.7)
    bm.normal_update();return bm
def export(path):
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_yup=True)

# ---- creature (faces -Y) ----
reset()
head=empty('head')
up=lambda p:p.z>-.035
obj('skull_shell',ell((0,-.12,0),(.3,.55,.25),64,40,keep=up,holes=.42,thick=.018,dent=.09),'shell',head)
obj('brow',ell((0,.05,.07),(.33,.3,.23),48,32,keep=up,holes=.34,thick=.016,dent=.07,seed=9),'shell',head)
obj('endo_skull',ell((0,-.1,0),(.25,.49,.2),32,20,keep=up,dent=.05),'metal',head)
obj('palate',ell((0,-.12,-.03),(.26,.5,.05),32,16),'gum',head)
for s in(-1,1):
    e=Vector((s*.165,-.27,.19))
    obj('socket',torus(e+Vector((0,-.035,0)),.092,.022,'Y'),'metal',head)
    obj('eyeball%d'%(s+1),ell(e,(.078,.078,.078),24,16),'eye',head)
    obj('pupil%d'%(s+1),ell(e+Vector((0,-.075,0)),(.022,.008,.022),16,10),'pupil',head)
    obj('lid',ell(e,(.092,.092,.092),24,16,keep=lambda p:p.z>.03+p.y*.5,thick=.008),'shell',head)
    obj('nostril',torus((s*.07,-.63,.075),.028,.012,'Y',16),'metal',head)
    obj('fin',tube(bez((s*.27,.08,.1),(s*.5,.22,.22),(s*.55,.4,.12)),.028,6,.004),'metal',head)
    for k in range(3):
        obj('whisker',tube(bez((s*.1,-.62,0),(s*(.24+k*.05),-.7,-.02-k*.07),(s*(.25+k*.06),-.55,-.22-k*.12)),.007,6),'wire',head)
    obj('piston',tube([(s*.24,.12,-.02),(s*.2,-.08,-.2)],.022),'metal',head)
for i in range(6):
    y=-.02+i*.085;obj('crest',tube([(0,y,.27-i*.025),(0,y+.09,.4-i*.045)],.025,5,.002),'metal',head,False)
def teeth(parent,rx,ry,cy,z,sign,n,name):
    for i in range(n):
        t=math.pi*(1.04+.92*i/(n-1));x=rx*math.cos(t);y=cy+ry*math.sin(t)
        L=random.uniform(.05,.11)*(1.25 if i%5==2 else 1)
        b=Vector((x*.95,y,z));tip=b+Vector((random.uniform(-.012,.012),random.uniform(-.015,.01),sign*L))
        obj(name,tube(bez(b,b.lerp(tip,.5)+Vector((x*.06,0,0)),tip,5),random.uniform(.018,.026),7,.002),'tooth',parent)
teeth(head,.28,.52,-.12,-.025,-1,25,'tooth_u')
jaw=empty('jaw',(0,.1,-.06));jaw.parent=head
dn=lambda p:p.z<.0
obj('jaw_shell',ell((0,-.2,-.02),(.27,.48,.17),56,32,keep=dn,holes=.38,thick=.016,dent=.08,seed=5),'shell',jaw)
obj('jaw_endo',ell((0,-.19,-.02),(.23,.44,.13),32,20,keep=dn),'metal',jaw)
obj('tongue_bed',ell((0,-.2,-.035),(.23,.43,.03),32,16),'gum',jaw)
obj('tongue',tube(bez((0,.0,-.04),(0,-.25,.03),(0,-.47,-.02)),.06,12,.02),'gum',jaw)
teeth(jaw,.25,.45,-.2,-.015,1,23,'tooth_l')
for o in jaw.children:o.data.transform(Matrix.Translation((0,-.1,.06)))
for s in(-1,1):
    obj('hinge',tube([(s*.22,.1,-.06),(s*.33,.1,-.06)],.07,16),'metal',head,False)
    obj('bolt',ell((s*.34,.1,-.06),(.02,.03,.03),12,8),'wire',head)
# neck segment: axis +Z, height .2
for v,(h,sd) in enumerate([(.55,2),(.22,7)]):
    g=empty('neck%d'%v)
    bm=tube([(0,0,-.085),(0,0,-.03),(0,0,.03),(0,0,.095)],.19,32,.175,cap=False)
    bm.faces.ensure_lookup_table()
    dead=[f for f in bm.faces if noise.noise(f.calc_center_median()*9+Vector((sd,0,0)))>h]
    bmesh.ops.delete(bm,geom=dead,context='FACES')
    bmesh.ops.solidify(bm,geom=bm.faces[:],thickness=.014);bm.normal_update()
    obj('nshell',bm,'shell',g,False)
    obj('nrim',torus((0,0,-.09),.172,.016),'metal',g)
    obj('vert',tube([(0,0,-.13),(0,0,.13)],.07,12),'metal',g,False)
    obj('disc',tube([(0,0,-.02),(0,0,.02)],.14,20),'metal',g,False)
    for k in range(5):
        a=k*1.257+v;obj('cable',tube(bez((.11*math.cos(a),.11*math.sin(a),-.13),(.17*math.cos(a+.4),.17*math.sin(a+.4),0),(.11*math.cos(a+.2),.11*math.sin(a+.2),.13)),.012,6),'wire',g)
    obj('spine',tube([(0,.17,-.02),(0,.29,.09)],.03,5,.003),'metal',g,False)
hump=empty('hump')
top=lambda p:p.z>-.1
obj('hshell',ell((0,0,0),(.55,.8,.42),64,40,keep=top,holes=.36,thick=.025,dent=.1,seed=2),'shell',hump)
obj('hendo',ell((0,0,0),(.47,.72,.34),32,20,keep=top),'metal',hump)
for i in range(5):
    y=-.5+i*.25;k=math.sqrt(1-(y/.82)**2)
    obj('rib',torus((0,y,0),.555*k,.018,'Y'),'metal',hump)
    obj('hsp',tube([(0,y,.41*k),(0,y+.12,.41*k+.15)],.045,5,.003),'metal',hump,False)
fl=empty('flipper')
obj('fshell',ell((.36,0,0),(.36,.15,.045),40,24,holes=.45,thick=.012,dent=.1,seed=11),'shell',fl)
for k in(-1,0,1):obj('strut',tube([(0,0,0),(.34,k*.07,0),(.68,k*.1,0)],.016),'metal',fl)
obj('fjoint',ell((0,0,0),(.07,.07,.07),16,10),'metal',fl)
export('models/creature.glb')

# ---- fridge (front -Y), .95 x .62 x 1.78 ----
reset()
b=empty('fridge')
for n,c,s in [('l',(-.45,0,.89),(.06,.6,1.74)),('r',(.45,0,.89),(.06,.6,1.74)),('t',(0,0,1.75),(.96,.6,.08)),('bt',(0,0,.1),(.96,.6,.16)),('bk',(0,.28,.92),(.9,.05,1.66))]:
    obj(n,box(c,s,.022),'paint',b,False)
for n,c,s in [('il',(-.413,0,.94),(.012,.54,1.54)),('ir',(.413,0,.94),(.012,.54,1.54)),('ib',(0,.248,.94),(.83,.012,1.54))]:
    obj(n,box(c,s),'liner',b,False)
for z in(.42,.76,1.1,1.42):
    for k in range(9):obj('wire',tube([(-.41,-.25+k*.06,z),(.41,-.25+k*.06,z)],.006,6),'chrome',b)
    obj('lip',tube([(-.41,-.27,z),(.41,-.27,z)],.012,8),'chrome',b)
obj('lamp',box((0,-.2,1.695),(.3,.06,.025),.008),'glow',b,False)
for k in range(9):obj('vent',box((-.32+k*.08,-.305,.1),(.045,.012,.09),.004),'chrome',b,False)
d=empty('door',(-.47,-.33,0));d.parent=b
obj('dpanel',box((.47,-.03,.94),(.94,.07,1.68),.032),'paint',d,False)
obj('dliner',box((.47,.012,.94),(.8,.012,1.52),.004),'liner',d,False)
obj('handle',tube([(.84,-.07,.82),(.84,-.13,.86),(.84,-.13,1.22),(.84,-.07,1.26)],.018,10),'chrome',d)
for z in(.3,1.55):obj('hg',tube([(.02,-.03,z),(.02,-.03,z+.12)],.025),'chrome',d)
export('models/fridge.glb')
