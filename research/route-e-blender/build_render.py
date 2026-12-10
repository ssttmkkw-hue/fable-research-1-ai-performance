# build_render.py — 把 export_scene.mjs 倒出来的一帧重建成 Blender 场景，用 Cycles（CPU）渲染。
#
#   <venv>/bin/python build_render.py --scene <dir/tNN> --tier 1|2 --out out.png
#        [--res 1280x720] [--samples 192] [--blend out.blend] [--no <feature,feature>] [--exposure 0.0]
#   （也可以 blender -b -P build_render.py -- <同样的参数>）
#
# 档位 1 = 同一份几何，只换渲染器：Principled 材质（粗糙 + sheen）、物理灯、真景深、路径追踪 + 降噪。
# 档位 2 = 再加 Blender 里便宜、three.js 里难做的东西：细分、真的绒毛（粒子毛发）、体积光、
#          雪地置换 + 次表面、头发融合重网格、亮眼睛、木纹、合成器里的辉光/调色/颗粒。
#          --no fuzz,volume,subdiv,snow,hair,comp,eyes 可以逐项关掉（用来做消融对比）。
import bpy, bmesh, json, sys, os, math, time
import numpy as np
from mathutils import Vector

# ───────────────────────── 参数 ─────────────────────────
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
SCENE = arg('--scene'); TIER = int(arg('--tier', '1')); OUT = arg('--out', 'out.png')
RW, RH = [int(v) for v in arg('--res', '1280x720').split('x')]
SAMPLES = int(arg('--samples', '128' if TIER == 1 else '256'))
NO = set((arg('--no', '') or '').split(','))
EXPOSURE = float(arg('--exposure', '0'))
T2 = TIER >= 2
def on(f): return T2 and f not in NO
# 调光用：--L lamp=1.2,key=0.6,eye=0.5,amb=0.7,moon=1,fill=1,win=1,door=1
LS = dict(kv.split('=') for kv in (arg('--L', '') or '').split(',') if '=' in kv)
def ls(name, default=1.0): return float(LS.get(name, default))
T0 = time.time()

# ───────────────────────── 读数据 ─────────────────────────
M = json.load(open(os.path.join(SCENE, 'scene.json')))
BIN = np.fromfile(os.path.join(SCENE, 'geo.bin'), dtype=np.uint8)
def farr(r, w): return np.frombuffer(BIN, dtype='<f4', count=r['n'], offset=r['off']).reshape(-1, w).astype(np.float64)
def iarr(r): return np.frombuffer(BIN, dtype='<u4', count=r['n'], offset=r['off']).astype(np.int64)
def conv(p):  # three.js (x 右, y 上, z 朝镜头) → Blender (x 右, y 远离镜头, z 上)
    p = np.asarray(p, dtype=np.float64); return np.stack([p[..., 0], -p[..., 2], p[..., 1]], axis=-1)
def V(p): return Vector(conv(p).tolist())

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

# 布景里的网格没有名字，按材质颜色认
SET_HEX = {
    'aab3d2': 'snow', 'c4d0ea': 'pineSnow', '7a84a6': 'field', '6a7498': 'trackbed', '7780a6': 'trackbedF', '7c85aa': 'platformSide', '828bb2': 'platformTop',
    '5e4638': 'wood', '4a3428': 'woodDark', '262a3a': 'iron', '1c2440': 'lampShade', '1c3340': 'pine', '8f9dca': 'rail', 'c4cdea': 'railF',
    '3c4468': 'platformFront', '4a5378': 'platformBack', '2a2f4a': 'sleeper', '7c7a92': 'houseWall', '5d5c74': 'houseBatten', '4a3f4c': 'houseFrame', '3a3f66': 'houseRoof',
    'e8e4d6': 'signBoard', 'ffffff': 'signFace', '2f5650': 'trainBody', '1c3032': 'trainDark', '1f2e36': 'trainRoof', 'd9cfae': 'trainStripe',
}
CLOTH = {'torso', 'arm', 'cuff', 'leg', 'scarf', 'capCrown', 'capBand', 'capBrim', 'capButton', 'collar', 'button'}
SKIN = {'skull', 'ear', 'hand', 'neck', 'nose'}
HAIRY = {'hair', 'hairShell', 'mustache'}

def part_of(r):
    m = r['mat']
    if r['owner'] == 'set':
        if r['tag']: return r['tag']
        if m['kind'] == 'shader': return 'skip'
        if m['kind'] == 'basic':
            if m['additive']: return 'skip'           # 车窗在站台上的假光斑：Cycles 里窗子自己会照亮地面
            if m['vcol']: return 'hills'
            if m['map']: return 'window'
            return 'silhouette' if m['hex'] == '5a3a26' else 'glow'
        return SET_HEX.get(m['hex'], 'misc')
    return r['tag'] or 'misc'

# ───────────────────────── 网格 ─────────────────────────
groups = {}
for r in M['meshes']:
    part = part_of(r)
    if part == 'skip': continue
    m = r['mat']
    key = (r['owner'], part, m['kind'], tuple(round(c, 4) for c in m['color']), m['map'], m['vcol'], round(m['opacity'], 2))
    groups.setdefault(key, []).append(r)

def make_mesh(name, recs):
    P, N, I, UV, C = [], [], [], [], []; base = 0
    has_uv = all('uv' in r for r in recs); has_col = all('col' in r for r in recs)
    for r in recs:
        p = farr(r['pos'], 3); P.append(conv(p)); N.append(conv(farr(r['nor'], 3))); I.append(iarr(r['idx']) + base); base += len(p)
        if has_uv: UV.append(farr(r['uv'], 2))
        if has_col: C.append(farr(r['col'], 3))
    P = np.concatenate(P); N = np.concatenate(N); I = np.concatenate(I)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P)); me.vertices.foreach_set('co', P.ravel())
    me.loops.add(len(I)); me.loops.foreach_set('vertex_index', I)
    nt = len(I) // 3
    me.polygons.add(nt); me.polygons.foreach_set('loop_start', np.arange(0, len(I), 3)); me.polygons.foreach_set('loop_total', np.full(nt, 3))
    if has_uv:
        uv = np.concatenate(UV)[I]; me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel())
    if has_col:
        c = np.concatenate(C); ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], axis=1).ravel())
    me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(nt, dtype=bool))
    ln = np.linalg.norm(N, axis=1, keepdims=True); N = np.where(ln > 1e-6, N / np.maximum(ln, 1e-9), np.array([0, 0, 1.0]))
    me.normals_split_custom_set_from_vertices(N.tolist())   # 与 three.js 完全相同的法线（盒子的硬边、圆角都保留）
    ob = bpy.data.objects.new(name, me); col.objects.link(ob)
    return ob

OBJ = {}   # (owner, part) → [objects]
for key, recs in groups.items():
    owner, part = key[0], key[1]
    ob = make_mesh(f'{owner}.{part}', recs); ob['mat'] = json.dumps(recs[0]['mat']); ob['part'] = part; ob['owner'] = owner
    OBJ.setdefault((owner, part), []).append(ob)
print(f'[{time.time() - T0:.1f}s] meshes: {len(M["meshes"])} records → {sum(len(v) for v in OBJ.values())} objects')

def weld(ob, dist=1e-4, quads=True):
    """把 three.js 几何里的接缝重复顶点焊起来（细分/毛发/置换都需要连续的面）。会丢掉自定义法线，改成平滑着色。"""
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    if quads: bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=0.9, angle_shape_threshold=0.9)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); me.update()
    for p in me.polygons: p.use_smooth = True

def area_of(ob):
    return float(sum(p.area for p in ob.data.polygons))

# ───────────────────────── 材质 ─────────────────────────
IMG = {}
def image(name, colorspace='sRGB'):
    k = (name, colorspace)
    if k not in IMG:
        im = bpy.data.images.load(os.path.join(SCENE, name + '.png')); im.colorspace_settings.name = colorspace; IMG[k] = im
    return IMG[k]

class NT:
    """节点树的小包装"""
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name); self.mat.use_nodes = True
        self.t = self.mat.node_tree; self.t.nodes.clear(); self.out = self.n('ShaderNodeOutputMaterial')
    def n(self, typ, **kw):
        nd = self.t.nodes.new(typ)
        for k, v in kw.items():
            if hasattr(nd, k): setattr(nd, k, v)
            else: nd.inputs[k].default_value = v
        return nd
    def l(self, a, b): self.t.links.new(a, b)
    def surface(self, sh): self.l(sh, self.out.inputs['Surface'])

def rgba(c, k=1.0): return (c[0] * k, c[1] * k, c[2] * k, 1.0)

def noise_bump(nt, bsdf, scale, strength, detail=4.0, dist=0.002):
    tc = nt.n('ShaderNodeTexCoord'); nz = nt.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail; nz.inputs['Roughness'].default_value = 0.7
    nt.l(tc.outputs['Object'], nz.inputs['Vector'])
    bp = nt.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = strength; bp.inputs['Distance'].default_value = dist
    nt.l(nz.outputs['Factor'], bp.inputs['Height']); nt.l(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return nz

def base_color(nt, mi, vary=0.0, vary_scale=900.0):
    """基础色 = 材质色 ×（贴图）×（顶点色）×（细噪点），返回一个颜色输出口"""
    rgb = nt.n('ShaderNodeRGB'); rgb.outputs[0].default_value = rgba(mi['color']); outp = rgb.outputs[0]
    def mul(a, b):
        mx = nt.n('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mx.inputs['Factor'].default_value = 1.0
        nt.l(a, mx.inputs['A']); nt.l(b, mx.inputs['B']); return mx.outputs['Result']
    tex = None
    if mi['map'] and mi['map'] != 'tex_0':   # tex_0 = 毛毡噪点贴图，这里用程序纹理代替
        tex = nt.n('ShaderNodeTexImage'); tex.image = image(mi['map']); outp = mul(outp, tex.outputs['Color'])
    if mi['vcol']:
        vc = nt.n('ShaderNodeVertexColor'); vc.layer_name = 'Col'; outp = mul(outp, vc.outputs['Color'])
    if vary > 0:
        tc = nt.n('ShaderNodeTexCoord'); nz = nt.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = vary_scale; nz.inputs['Detail'].default_value = 2.0
        nt.l(tc.outputs['Object'], nz.inputs['Vector'])
        mr = nt.n('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.25; mr.inputs['From Max'].default_value = 0.75; mr.inputs['To Min'].default_value = 1 - vary; mr.inputs['To Max'].default_value = 1 + vary * 0.5
        nt.l(nz.outputs['Factor'], mr.inputs['Value']); outp = mul(outp, mr.outputs['Result'])
    return outp, tex

def principled(nt, **kw):
    b = nt.n('ShaderNodeBsdfPrincipled')
    for k, v in kw.items(): b.inputs[k].default_value = v
    return b

def mat_felt(name, mi, rough=0.95, sheen=0.6, sss=0.0, fuzzy=False):
    nt = NT(name); c, _ = base_color(nt, mi, vary=0.10 if not T2 else 0.16)
    b = principled(nt, Roughness=rough); b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Sheen Roughness'].default_value = 0.3; b.inputs['Specular IOR Level'].default_value = 0.15
    nt.l(c, b.inputs['Base Color'])
    st = nt.n('ShaderNodeMix', data_type='RGBA'); st.inputs['Factor'].default_value = 0.35; st.inputs['B'].default_value = (1, 1, 1, 1); nt.l(c, st.inputs['A']); nt.l(st.outputs['Result'], b.inputs['Sheen Tint'])   # 绒光带底色，不发白
    if sss > 0:
        b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (0.9, 0.5, 0.35); b.inputs['Subsurface Scale'].default_value = 0.012
    noise_bump(nt, b, 1400.0 if not T2 else 2200.0, 0.25 if not T2 else 0.5, dist=0.0015)
    nt.surface(b.outputs['BSDF']); return nt.mat

def mat_plain(name, mi, rough=0.7, metallic=0.0, coat=0.0, spec=0.5, bump=None, vary=0.0):
    nt = NT(name); c, _ = base_color(nt, mi, vary=vary, vary_scale=60.0)
    b = principled(nt, Roughness=rough, Metallic=metallic); b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.15; b.inputs['Specular IOR Level'].default_value = spec
    nt.l(c, b.inputs['Base Color'])
    if bump: noise_bump(nt, b, bump[0], bump[1], dist=bump[2] if len(bump) > 2 else 0.003)
    nt.surface(b.outputs['BSDF']); return nt.mat

def mat_wood(name, mi):
    """档位 2：程序木纹（沿长边拉伸的噪声）+ 凹凸"""
    nt = NT(name); tc = nt.n('ShaderNodeTexCoord'); mp = nt.n('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (2.0, 40.0, 40.0)
    nt.l(tc.outputs['Object'], mp.inputs['Vector'])
    nz = nt.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.0; nz.inputs['Detail'].default_value = 6.0; nz.inputs['Roughness'].default_value = 0.65; nz.inputs['Distortion'].default_value = 1.2
    nt.l(mp.outputs['Vector'], nz.inputs['Vector'])
    ramp = nt.n('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.3; ramp.color_ramp.elements[0].color = rgba(mi['color'], 0.55); ramp.color_ramp.elements[1].position = 0.7; ramp.color_ramp.elements[1].color = rgba(mi['color'], 1.25)
    nt.l(nz.outputs['Factor'], ramp.inputs['Factor'])
    b = principled(nt, Roughness=0.55); b.inputs['Coat Weight'].default_value = 0.25; b.inputs['Coat Roughness'].default_value = 0.35
    nt.l(ramp.outputs['Color'], b.inputs['Base Color'])
    bp = nt.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.35; bp.inputs['Distance'].default_value = 0.004
    nt.l(nz.outputs['Factor'], bp.inputs['Height']); nt.l(bp.outputs['Normal'], b.inputs['Normal'])
    nt.surface(b.outputs['BSDF']); return nt.mat

def mat_snow(name, mi, tex_k=1.0):
    """雪。档位 1：照搬 three.js 的颜色，粗糙漫反射。档位 2：次表面 + 细碎闪光 + 颗粒凹凸。"""
    nt = NT(name); c, tex = base_color(nt, mi)
    if not on('snow'):
        b = principled(nt, Roughness=0.9); b.inputs['Sheen Weight'].default_value = 0.2; nt.l(c, b.inputs['Base Color']); nt.surface(b.outputs['BSDF']); return nt.mat
    b = principled(nt, Roughness=0.55); nt.l(c, b.inputs['Base Color'])
    b.inputs['Subsurface Weight'].default_value = 1.0; b.inputs['Subsurface Radius'].default_value = (0.6, 0.8, 1.0); b.inputs['Subsurface Scale'].default_value = 0.035
    b.inputs['Specular IOR Level'].default_value = 0.6
    # 闪光：极细的 Voronoi 单元随机把法线拨歪，路灯下会出现一粒粒高光
    tc = nt.n('ShaderNodeTexCoord'); vo = nt.n('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 900.0
    nt.l(tc.outputs['Object'], vo.inputs['Vector'])
    nz = nt.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 55.0; nz.inputs['Detail'].default_value = 5.0; nz.inputs['Roughness'].default_value = 0.6; nt.l(tc.outputs['Object'], nz.inputs['Vector'])
    bp = nt.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.55; bp.inputs['Distance'].default_value = 0.01; nt.l(nz.outputs['Factor'], bp.inputs['Height'])
    bp2 = nt.n('ShaderNodeBump'); bp2.inputs['Strength'].default_value = 0.35; bp2.inputs['Distance'].default_value = 0.002; nt.l(vo.outputs['Color'], bp2.inputs['Height']); nt.l(bp.outputs['Normal'], bp2.inputs['Normal'])
    nt.l(bp2.outputs['Normal'], b.inputs['Normal'])
    nt.surface(b.outputs['BSDF']); return nt.mat

def mat_emit(name, color, cam_k=1.0, light_k=1.0, tex=None, vcol=False):
    """自发光。镜头看到的亮度和它照亮别人的强度分开给（Light Path · Is Camera Ray）"""
    nt = NT(name); rgb = nt.n('ShaderNodeRGB'); rgb.outputs[0].default_value = rgba(color); c = rgb.outputs[0]
    if tex or vcol:
        src = nt.n('ShaderNodeTexImage') if tex else nt.n('ShaderNodeVertexColor')
        if tex: src.image = image(tex)
        else: src.layer_name = 'Col'
        mx = nt.n('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mx.inputs['Factor'].default_value = 1.0; nt.l(c, mx.inputs['A']); nt.l(src.outputs['Color'], mx.inputs['B']); c = mx.outputs['Result']
    lp = nt.n('ShaderNodeLightPath'); mr = nt.n('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = light_k; mr.inputs['To Max'].default_value = cam_k
    nt.l(lp.outputs['Is Camera Ray'], mr.inputs['Value'])
    e = nt.n('ShaderNodeEmission'); nt.l(c, e.inputs['Color']); nt.l(mr.outputs['Result'], e.inputs['Strength'])
    nt.surface(e.outputs['Emission']); return nt.mat

def mat_face(name, mi, actor):
    """脸：贴图的 alpha 之外是透明的壳（盖在头骨球外 0.6%）。档位 2：眼睛区域加一层清漆，路灯会在眼睛里留下真的高光。"""
    nt = NT(name); tex = nt.n('ShaderNodeTexImage'); tex.image = image(mi['map']); tex.extension = 'CLIP'
    b = principled(nt, Roughness=0.85); b.inputs['Specular IOR Level'].default_value = 0.2; nt.l(tex.outputs['Color'], b.inputs['Base Color'])
    if on('eyes'):
        ey = nt.n('ShaderNodeTexImage'); ey.image = image(f'face_{actor}_eyes', 'Non-Color'); ey.extension = 'CLIP'
        nt.l(ey.outputs['Alpha'], b.inputs['Coat Weight']); b.inputs['Coat Roughness'].default_value = 0.06
        mr = nt.n('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.85; mr.inputs['To Max'].default_value = 0.25; nt.l(ey.outputs['Alpha'], mr.inputs['Value']); nt.l(mr.outputs['Result'], b.inputs['Roughness'])
        bp = nt.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.004; bp.invert = True; nt.l(tex.outputs['Alpha'], bp.inputs['Height']); nt.l(bp.outputs['Normal'], b.inputs['Normal'])
    tr = nt.n('ShaderNodeBsdfTransparent'); mx = nt.n('ShaderNodeMixShader')
    nt.l(tex.outputs['Alpha'], mx.inputs['Fac']); nt.l(tr.outputs['BSDF'], mx.inputs[1]); nt.l(b.outputs['BSDF'], mx.inputs[2])
    nt.surface(mx.outputs['Shader']); return nt.mat

def mat_card(name, mi):
    """纸质道具：按 alphaTest 剪出来的卡片。档位 2 给一点透光。"""
    nt = NT(name); tex = nt.n('ShaderNodeTexImage'); tex.image = image(mi['map'])
    b = principled(nt, Roughness=0.8); nt.l(tex.outputs['Color'], b.inputs['Base Color'])
    if T2: b.inputs['Subsurface Weight'].default_value = 0.3; b.inputs['Subsurface Scale'].default_value = 0.003; noise_bump(nt, b, 600.0, 0.15, dist=0.0005)
    gt = nt.n('ShaderNodeMath', operation='GREATER_THAN'); gt.inputs[1].default_value = max(0.05, mi['alphaTest']); nt.l(tex.outputs['Alpha'], gt.inputs[0])
    tr = nt.n('ShaderNodeBsdfTransparent'); mx = nt.n('ShaderNodeMixShader'); nt.l(gt.outputs[0], mx.inputs['Fac']); nt.l(tr.outputs['BSDF'], mx.inputs[1]); nt.l(b.outputs['BSDF'], mx.inputs[2])
    nt.surface(mx.outputs['Shader']); return nt.mat

def mat_decal(name, color, alpha):
    nt = NT(name); d = principled(nt, Roughness=1.0); d.inputs['Base Color'].default_value = rgba(color); d.inputs['Specular IOR Level'].default_value = 0.0
    tr = nt.n('ShaderNodeBsdfTransparent'); mx = nt.n('ShaderNodeMixShader'); mx.inputs['Fac'].default_value = alpha
    nt.l(tr.outputs['BSDF'], mx.inputs[1]); nt.l(d.outputs['BSDF'], mx.inputs[2]); nt.surface(mx.outputs['Shader']); return nt.mat

LK = M['env']['lightK']
def material_for(ob):
    mi = json.loads(ob['mat']); part = ob['part']; owner = ob['owner']; name = ob.name
    if owner == 'set':
        if part == 'footprint': return mat_decal(name, mi['color'], mi['opacity'])
        if part == 'hills': return mat_emit(name, (1, 1, 1), 1.0, 0.0, vcol=True)
        if part == 'window': return mat_emit(name, mi['color'], 1.6, 9.0 * ls('win'), tex=mi['map'])
        if part == 'silhouette': return mat_emit(name, mi['color'], 0.9, 0.0)
        if part == 'glow': return mat_emit(name, mi['color'], 1.0, 1.5)
        if part in ('snow', 'pineSnow', 'field', 'trackbed', 'trackbedF', 'platformSide', 'platformTop'): return mat_snow(name, mi)
        if part in ('wood', 'woodDark'): return mat_wood(name, mi) if T2 else mat_plain(name, mi, rough=0.75)
        if part in ('iron', 'lampShade'): return mat_plain(name, mi, rough=0.45, metallic=0.6 if T2 else 0.0, coat=0.3 if T2 else 0.0)
        if part in ('rail', 'railF'): return mat_plain(name, mi, rough=0.35, metallic=0.9 if T2 else 0.0)
        if part in ('trainBody', 'trainDark', 'trainRoof', 'trainStripe'): return mat_plain(name, mi, rough=0.6 if not T2 else 0.38, coat=0.0 if not T2 else 0.6, bump=(35.0, 0.04) if T2 else None)
        if part == 'pine': return mat_felt(name, mi, sheen=0.1)
        if part == 'signFace': return mat_plain(name, mi, rough=0.5 if T2 else 0.8)
        return mat_plain(name, mi, rough=0.8, bump=(120.0, 0.15) if T2 else None)
    if owner.startswith('prop:'):
        if mi['map'] and mi['map'] != 'tex_0': return mat_card(name, mi)
        if mi['hex'] == 'd7b46a': return mat_plain(name, mi, rough=0.3, metallic=1.0 if T2 else 0.0)
        return mat_plain(name, mi, rough=0.6 if not T2 else 0.45, coat=0.0 if not T2 else 0.2, bump=(300.0, 0.25, 0.001) if T2 else None)   # 皮箱
    if part == 'face': return mat_face(name, mi, owner)
    if part in SKIN: return mat_felt(name, mi, rough=0.85, sheen=0.06, sss=0.35 if T2 else 0.0)
    if part == 'boot': return mat_plain(name, mi, rough=0.6 if not T2 else 0.4, coat=0.0 if not T2 else 0.3)
    return mat_felt(name, mi, sheen=0.12 + 0.12 * min(1.0, mi['rim']))

# ───────────────────────── 档位 2 的几何加工 ─────────────────────────
def subdiv(ob, levels=1):
    m = ob.modifiers.new('subdiv', 'SUBSURF'); m.levels = levels; m.render_levels = levels; return m

FUZZ_MATS = {}
def add_fuzz(ob, per_m2, length, radius, seed=1, rough=0.02):
    """真的毛：粒子毛发（短、乱、细）。Cycles 把每根渲染成曲线。"""
    a = area_of(ob); n = int(a * per_m2)
    if n < 50: return 0
    md = ob.modifiers.new('fuzz', 'PARTICLE_SYSTEM'); ps = ob.particle_systems[-1]; s = ps.settings
    s.type = 'HAIR'; s.count = n; s.hair_length = length; s.hair_step = 3; s.display_step = 3; s.render_step = 3
    s.use_advanced_hair = True; s.emit_from = 'FACE'; s.distribution = 'RAND'; s.use_modifier_stack = True
    s.normal_factor = 1.0; s.factor_random = 0.9; s.tangent_factor = 0.0; s.length_random = 0.6
    s.brownian_factor = 0.02; s.roughness_endpoint = rough; s.roughness_end_shape = 1.0
    s.root_radius = radius; s.tip_radius = radius * 0.35; s.radius_scale = 1.0; s.shape = 0.0
    ps.seed = seed
    return n

def remesh_union(objs, name, voxel, smooth_iter=8, mat=None):
    """把几块互相穿插的椭球/壳融合成一个连续的体（体素重网格 + 平滑）。three.js 里"一瓣一瓣"的头发在这里变成一整团。"""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); ob = objs[0]; ob.name = name
    rm = ob.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; rm.use_smooth_shade = True
    sm = ob.modifiers.new('smooth', 'CORRECTIVE_SMOOTH'); sm.iterations = smooth_iter; sm.factor = 0.6; sm.use_only_smooth = True
    bpy.ops.object.modifier_apply(modifier='remesh'); bpy.ops.object.modifier_apply(modifier='smooth')
    return ob

if T2:
    for (owner, part), obs in list(OBJ.items()):
        if owner == 'set':
            if part == 'snow' and on('snow'):
                for ob in obs:
                    weld(ob); subdiv(ob, 2)
                    tx = bpy.data.textures.new('snowlump', 'CLOUDS'); tx.noise_scale = 0.22; tx.noise_depth = 3
                    d = ob.modifiers.new('lump', 'DISPLACE'); d.texture = tx; d.strength = 0.035; d.mid_level = 0.5; d.texture_coords = 'GLOBAL'
            continue
        if owner.startswith('prop:'): continue
        if part == 'face': continue
        if on('subdiv') and part not in ('hairShell',):
            for ob in obs: weld(ob); subdiv(ob, 1 if part in ('torso',) else 2)

    # 头发：发壳加厚（真的有厚度的一层毡），和后脑/鬓发的椭球融合成一个整体
    for id_, A in M['actors'].items():
        shell = OBJ.get((id_, 'hairShell'), []); lumps = OBJ.get((id_, 'hair'), [])
        if not shell: continue
        R = A['headR']
        if on('hair'):
            for ob in shell:
                weld(ob, quads=False)
                so = ob.modifiers.new('thick', 'SOLIDIFY'); so.thickness = R * (0.075 if lumps else 0.05); so.offset = 1.0
                bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.modifier_apply(modifier='thick'); ob.select_set(False)
            for ob in lumps:
                for m in list(ob.modifiers): ob.modifiers.remove(m)
            if lumps:
                mat_src = lumps[0]['mat']
                merged = remesh_union(shell + lumps, f'{id_}.hairMerged', voxel=R * 0.035, smooth_iter=12)
                merged['part'] = 'hair'; merged['owner'] = id_; merged['mat'] = mat_src
                OBJ[(id_, 'hair')] = [merged]; OBJ[(id_, 'hairShell')] = []
            else:
                for ob in shell: subdiv(ob, 1)

    # 雪地：把站台顶面换成一张细网格，高度 = 起伏噪声 − 脚印坑 − 常走的地方踩实
    if on('snow') and OBJ.get(('set', 'platformTop')):
        old = OBJ[('set', 'platformTop')][0]; co = np.array([v.co[:] for v in old.data.vertices])
        x0, x1 = max(co[:, 0].min(), M['camera']['look'][0] - 9), min(co[:, 0].max(), M['camera']['look'][0] + 9); y0, y1 = co[:, 1].min(), co[:, 1].max()
        gx0, gx1 = co[:, 0].min(), co[:, 0].max()
        step = 0.012; nx = int((x1 - x0) / step) + 1; ny = int((y1 - y0) / step) + 1
        X, Y = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(y0, y1, ny))
        rs = np.random.RandomState(5); Z = np.zeros_like(X)
        for k in range(28):   # 低频起伏（若干随机方向的正弦叠加）
            f = 1.2 * 1.22 ** k; a = rs.uniform(0, math.pi); ph = rs.uniform(0, 6.28); Z += 0.022 / (1 + k * 0.45) * np.sin((X * math.cos(a) + Y * math.sin(a)) * f + ph)
        trod = np.exp(-((-Y + 0.15) / 0.6) ** 2) * np.exp(-((X - 0.2) / 4.5) ** 2); Z = Z * (1 - 0.6 * trod) - 0.012 * trod   # 与 groundTexture() 的 trod 同一个分布
        edge = np.minimum(Y - y0, y1 - Y); Z *= np.clip(edge / 0.25, 0, 1)
        for px, pz, yaw, sx, sz in M['prints']:   # 脚印：真的坑（three.js 里是朝镜头掀起来的贴片）
            bx, by = px, -pz; dx, dy = X - bx, Y - by; c, s = math.cos(yaw), math.sin(yaw)
            u = (dx * c - dy * s) / (sx * 1.35); v = (dx * s + dy * c) / (sz * 1.25); r2 = u * u + v * v
            Z -= 0.035 * np.clip(1.25 - r2, 0, 1) ** 0.6; Z += 0.008 * np.exp(-((np.sqrt(r2) - 1.2) / 0.22) ** 2)
        me = bpy.data.meshes.new('groundFine'); nv = nx * ny
        me.vertices.add(nv); me.vertices.foreach_set('co', np.stack([X, Y, Z + 0.004], axis=-1).ravel())
        ii = np.arange(nv).reshape(ny, nx); q = np.stack([ii[:-1, :-1], ii[:-1, 1:], ii[1:, 1:], ii[1:, :-1]], axis=-1).reshape(-1, 4)
        me.loops.add(q.size); me.loops.foreach_set('vertex_index', q.ravel()); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4)); me.polygons.foreach_set('loop_total', np.full(len(q), 4))
        uv = np.stack([(X - gx0) / (gx1 - gx0), 1 - (Y - y0) / (y1 - y0)], axis=-1)   # three 的 PlaneGeometry 旋转后：v=1 在远离镜头一侧（z=Z0）… 见下
        uv[..., 1] = (Y - y0) / (y1 - y0)
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.reshape(-1, 2)[q.ravel()].ravel())
        me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(q), dtype=bool))
        g = bpy.data.objects.new('set.groundFine', me); col.objects.link(g); g['mat'] = old['mat']; g['part'] = 'platformTop'; g['owner'] = 'set'
        OBJ[('set', 'platformTop')].append(g)
        # 脚印贴片不要了
        for ob in OBJ.get(('set', 'footprint'), []): bpy.data.objects.remove(ob)
        OBJ[('set', 'footprint')] = []

# 赋材质
for (owner, part), obs in OBJ.items():
    for ob in obs:
        ob.data.materials.clear(); ob.data.materials.append(material_for(ob))
        if part == 'footprint': ob.visible_shadow = False
        if part == 'face': ob.visible_shadow = False

# 绒毛（要在赋材质之后：毛用所在表面的材质）
NF = 0
if on('fuzz'):
    FK = float(arg('--fuzz-k', '1.0'))
    for (owner, part), obs in OBJ.items():
        if owner == 'set' or owner.startswith('prop:'): continue
        for i, ob in enumerate(obs):
            if part in CLOTH: NF += add_fuzz(ob, 55000 * FK, 0.013, 0.0007, seed=i + 3)
            elif part in HAIRY: NF += add_fuzz(ob, 80000 * FK, 0.018, 0.0008, seed=i + 7, rough=0.05)
            elif part in SKIN: NF += add_fuzz(ob, 45000 * FK, 0.006, 0.0005, seed=i + 11)
    print(f'[{time.time() - T0:.1f}s] fuzz: {NF} strands')

# ───────────────────────── 雪花 ─────────────────────────
def make_flakes(flakes):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.5); bm.verts.ensure_lookup_table()
    bv = np.array([v.co[:] for v in bm.verts]); bf = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free()
    F = np.array(flakes); P = conv(F[:, :3]); D = F[:, 3] * (0.8 if not T2 else 0.7)
    rs = np.random.RandomState(3)
    sc = np.stack([D * rs.uniform(0.8, 1.2, len(D)), D * rs.uniform(0.8, 1.2, len(D)), D * rs.uniform(0.5, 0.9, len(D))], axis=-1)
    verts = (bv[None, :, :] * sc[:, None, :] + P[:, None, :]).reshape(-1, 3); faces = (bf[None, :, :] + (np.arange(len(F)) * len(bv))[:, None, None]).reshape(-1, 3)
    me = bpy.data.meshes.new('flakes'); me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.ravel())
    me.loops.add(faces.size); me.loops.foreach_set('vertex_index', faces.ravel()); me.polygons.add(len(faces)); me.polygons.foreach_set('loop_start', np.arange(0, faces.size, 3)); me.polygons.foreach_set('loop_total', np.full(len(faces), 3))
    me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    ob = bpy.data.objects.new('flakes', me); col.objects.link(ob)
    nt = NT('flake'); b = principled(nt, Roughness=0.6); b.inputs['Base Color'].default_value = (0.9, 0.93, 1.0, 1.0)
    b.inputs['Subsurface Weight'].default_value = 1.0 if T2 else 0.0; b.inputs['Subsurface Radius'].default_value = (1, 1, 1); b.inputs['Subsurface Scale'].default_value = 0.02
    b.inputs['Emission Color'].default_value = (0.55, 0.65, 1.0, 1.0); b.inputs['Emission Strength'].default_value = 0.06   # 夜里雪花自己"提"一点亮（三维版是不受光的亮点）
    nt.surface(b.outputs['BSDF']); me.materials.append(nt.mat)
    ob.visible_shadow = False
    return ob
if M['snow']: make_flakes(M['snow'])

# ───────────────────────── 相机 ─────────────────────────
C = M['camera']
cam = bpy.data.cameras.new('cam'); camo = bpy.data.objects.new('cam', cam); col.objects.link(camo); scene.camera = camo
camo.location = V(C['pos']); d = V(C['look']) - V(C['pos']); camo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24.0; cam.lens = 12.0 / math.tan(math.radians(C['fovY']) / 2)
cam.clip_start = 0.5; cam.clip_end = 800
cam.dof.use_dof = True; cam.dof.focus_distance = C['focus']
# three.js 后期里 CoC 半径(px) = |1/对焦 − 1/z| · aperture；真实镜头 CoC 直径(mm) = f²/N · |1/对焦 − 1/z| / 1000 → N = 0.015 f² / aperture（720 px 对 24 mm）
cam.dof.aperture_fstop = max(1.4, 0.015 * cam.lens ** 2 / C['apertureJS']) * float(arg('--fstop-k', '1.0'))
print(f'camera: lens {cam.lens:.0f} mm  f/{cam.dof.aperture_fstop:.1f}  focus {C["focus"]} m  w {C["w"]:.2f} m')

# ───────────────────────── 灯 ─────────────────────────
LIGHTS = {l.get('name', l['type'] + str(i)): l for i, l in enumerate(M['lights'])}
def light(name, typ, pos, energy, color, target=None, **kw):
    L = bpy.data.lights.new(name, typ); L.energy = energy; L.color = color[:3]
    for k, v in kw.items(): setattr(L, k, v)
    o = bpy.data.objects.new(name, L); col.objects.link(o); o.location = V(pos)
    if target is not None: o.rotation_euler = (V(target) - V(pos)).to_track_quat('-Z', 'Y').to_euler()
    return o
WARM = (1.0, 0.56, 0.24); tr_on = M['env']['train'] >= 0
key = LIGHTS['key']; lamp = LIGHTS['lamp']; eye = LIGHTS['eye']
# 路灯（动机光源）：灯头处一盏向前下方的聚光，真的软阴影
light('lamp', 'SPOT', lamp['p'], 830 * LK * ls('lamp'), WARM, target=lamp['target'], spot_size=2 * lamp['angle'], spot_blend=0.7, shadow_soft_size=0.07)
# 主光：三维版里"作弊"挪到镜头侧的那盏，这里换成一块大的柔光板（面光源），影子是软的
light('key', 'AREA', key['p'], 480 * LK * ls('key'), (1.0, 0.62, 0.32), target=key['target'], shape='DISK', size=1.6, spread=math.radians(110))
# 眼神光：镜头方向的一点暖色补光
light('eye', 'AREA', eye['p'], 80 * ls('eye'), (1.0, 0.82, 0.65), target=[C['look'][0], 1.0, 0.0], shape='DISK', size=2.5)
# 月光（左后方的冷轮廓光）与冷补光
moon = LIGHTS['moon']; fill = LIGHTS['fill']
light('moon', 'SUN', [0, 0, 0], 0.35 * ls('moon'), (0.45, 0.58, 1.0), angle=math.radians(4)).rotation_euler = (-V(moon['p'])).to_track_quat('-Z', 'Y').to_euler()
light('fill', 'SUN', [0, 0, 0], 0.18 * ls('fill'), (0.5, 0.6, 1.0), angle=math.radians(25)).rotation_euler = (-V(fill['p'])).to_track_quat('-Z', 'Y').to_euler()
if tr_on:
    tl = LIGHTS['trainLight']; dl = LIGHTS['doorLight']
    if dl['intensity'] > 0.5:   # 车门开着：门洞本身是一块面光源，向站台泼一地暖光
        light('door', 'AREA', [dl['p'][0], 0.9, -3.62], 105 * ls('door') * dl['intensity'] / 60.0, (1.0, 0.66, 0.34), target=[dl['p'][0], 0.7, 0.0], shape='RECTANGLE', size=0.72, size_y=1.7, spread=math.radians(150))

# 环境：镜头看到的是夜空渐变；照明用的是冷蓝的天光（= 三维版的半球光）
world = bpy.data.worlds.new('night'); scene.world = world; world.use_nodes = True; wt = world.node_tree; wt.nodes.clear()
wo = wt.nodes.new('ShaderNodeOutputWorld'); bg = wt.nodes.new('ShaderNodeBackground')
tc = wt.nodes.new('ShaderNodeTexCoord'); sx = wt.nodes.new('ShaderNodeSeparateXYZ'); wt.links.new(tc.outputs['Generated'], sx.inputs[0])
mr = wt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 0.22; mr.interpolation_type = 'SMOOTHSTEP'; wt.links.new(sx.outputs['Z'], mr.inputs['Value'])
mx = wt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs['A'].default_value = (0.075, 0.10, 0.22, 1); mx.inputs['B'].default_value = (0.012, 0.018, 0.06, 1); wt.links.new(mr.outputs['Result'], mx.inputs['Factor'])
lp = wt.nodes.new('ShaderNodeLightPath'); mx2 = wt.nodes.new('ShaderNodeMix'); mx2.data_type = 'RGBA'; hemi = LIGHTS['hemi']
mx2.inputs['A'].default_value = rgba(hemi['color'], ls('amb') * hemi['intensity'] / math.pi); wt.links.new(mx.outputs['Result'], mx2.inputs['B']); wt.links.new(lp.outputs['Is Camera Ray'], mx2.inputs['Factor'])
wt.links.new(mx2.outputs['Result'], bg.inputs['Color']); wt.links.new(bg.outputs['Background'], wo.inputs['Surface'])

# 档位 2：一箱薄雾（均匀体积散射）——路灯的光锥、车窗/车门的光晕、远处的空气感都从这里来
if on('volume'):
    bpy.ops.mesh.primitive_cube_add(size=1.0); box = bpy.context.object; box.name = 'fogbox'
    cx = C['look'][0]; box.scale = (60, 34, 12); box.location = (cx, 3.0, 5.0)
    nt = NT('fog'); vol = nt.n('ShaderNodeVolumePrincipled'); vol.inputs['Color'].default_value = (0.8, 0.86, 1.0, 1); vol.inputs['Density'].default_value = float(arg('--fog', '0.016')); vol.inputs['Anisotropy'].default_value = 0.35
    nt.l(vol.outputs['Volume'], nt.out.inputs['Volume']); box.data.materials.append(nt.mat); box.visible_shadow = False

    # 哈气：三维版是几张半透明贴片，这里是几小团真的雾
    for i, s in enumerate(M['sprites']):
        if s['additive'] or s['opacity'] < 0.01: continue
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=s['s'] * 0.5, location=V(s['p'])); pf = bpy.context.object; pf.name = f'puff{i}'
        nt = NT(f'puff{i}'); vol = nt.n('ShaderNodeVolumePrincipled'); vol.inputs['Color'].default_value = (0.9, 0.93, 1.0, 1); vol.inputs['Density'].default_value = 18.0 * s['opacity']
        nt.l(vol.outputs['Volume'], nt.out.inputs['Volume']); pf.data.materials.append(nt.mat); pf.visible_shadow = False

# ───────────────────────── 渲染设置 ─────────────────────────
scene.render.engine = 'CYCLES'; cy = scene.cycles; cy.device = 'CPU'
scene.render.compositor_device = 'CPU'   # 无显卡：合成器必须走 CPU，否则初始化 GPU 失败直接退出
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.015 if T2 else 0.02
cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'
cy.max_bounces = 6; cy.diffuse_bounces = 3; cy.glossy_bounces = 3; cy.transparent_max_bounces = 12; cy.transmission_bounces = 4; cy.volume_bounces = 0
cy.sample_clamp_indirect = 6.0; cy.caustics_reflective = False; cy.caustics_refractive = False
scene.render.resolution_x = RW; scene.render.resolution_y = RH; scene.render.resolution_percentage = 100
scene.render.threads_mode = 'AUTO'; scene.render.use_persistent_data = False
scene.render.image_settings.file_format = 'PNG'; scene.render.filepath = os.path.abspath(OUT)
vs = scene.view_settings; vs.view_transform = arg('--view', 'AgX'); vs.exposure = EXPOSURE + float(arg('--ev', '0'))
try: vs.look = arg('--look', 'AgX - Medium High Contrast' if T2 else 'None')
except Exception as e: print('look:', e)

# 合成：辉光 + 暗角（两档都有，三维版也有）；档位 2 再加冷暗暖亮的分色和胶片颗粒
if 'comp' not in NO:
    ng = bpy.data.node_groups.new('post', 'CompositorNodeTree'); scene.compositing_node_group = ng
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    N = lambda t: ng.nodes.new(t); Lk = ng.links.new
    rl = N('CompositorNodeRLayers'); out = N('NodeGroupOutput'); cur = rl.outputs['Image']
    gl = N('CompositorNodeGlare'); gl.inputs['Type'].default_value = 'Bloom'; gl.inputs['Threshold'].default_value = 1.2; gl.inputs['Strength'].default_value = 0.35 if not T2 else 0.5; gl.inputs['Size'].default_value = 0.35
    Lk(cur, gl.inputs['Image']); cur = gl.outputs['Image']
    # 暗角
    em = N('CompositorNodeEllipseMask'); em.inputs['Size'].default_value = (1.15, 1.25)
    bl = N('CompositorNodeBlur'); bl.inputs['Size'].default_value = (RW * 0.22, RW * 0.22); Lk(em.outputs['Mask'], bl.inputs['Image'])
    mrv = N('ShaderNodeMapRange'); mrv.inputs['To Min'].default_value = 0.45 if T2 else 0.6; mrv.inputs['To Max'].default_value = 1.0; Lk(bl.outputs['Image'], mrv.inputs['Value'])
    mv = N('ShaderNodeMix'); mv.data_type = 'RGBA'; mv.blend_type = 'MULTIPLY'; mv.inputs['Factor'].default_value = 1.0; Lk(cur, mv.inputs['A']); Lk(mrv.outputs['Result'], mv.inputs['B']); cur = mv.outputs['Result']
    if T2:
        cb = N('CompositorNodeColorBalance'); cb.inputs['Type'].default_value = 'Lift/Gamma/Gain'
        cb.inputs[4].default_value = (0.96, 0.99, 1.06, 1.0); cb.inputs[6].default_value = (0.98, 1.0, 1.03, 1.0); cb.inputs[8].default_value = (1.05, 1.0, 0.93, 1.0)
        Lk(cur, cb.inputs['Image']); cur = cb.outputs['Image']
        ic = N('CompositorNodeImageCoordinates'); Lk(rl.outputs['Image'], ic.inputs['Image']); wn = N('ShaderNodeTexWhiteNoise'); Lk(ic.outputs['Pixel'], wn.inputs['Vector'])
        gm = N('ShaderNodeMapRange'); gm.inputs['To Min'].default_value = 0.93; gm.inputs['To Max'].default_value = 1.07; Lk(wn.outputs['Value'], gm.inputs['Value'])
        mg = N('ShaderNodeMix'); mg.data_type = 'RGBA'; mg.blend_type = 'MULTIPLY'; mg.inputs['Factor'].default_value = 1.0; Lk(cur, mg.inputs['A']); Lk(gm.outputs['Result'], mg.inputs['B']); cur = mg.outputs['Result']
    Lk(cur, out.inputs[0])

if arg('--blend'): bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(arg('--blend')))
t_build = time.time() - T0
t1 = time.time(); bpy.ops.render.render(write_still=True); t_render = time.time() - t1
stats = {'scene': os.path.basename(SCENE.rstrip('/')), 'tier': TIER, 'res': [RW, RH], 'samples': SAMPLES, 'adaptive_threshold': cy.adaptive_threshold, 'denoiser': cy.denoiser,
         'build_s': round(t_build, 1), 'render_s': round(t_render, 1), 'fuzz_strands': NF, 'no': sorted(x for x in NO if x), 'blender': bpy.app.version_string, 'threads': os.cpu_count()}
print('STATS ' + json.dumps(stats))
with open(os.path.splitext(os.path.abspath(OUT))[0] + '.json', 'w') as f: json.dump(stats, f)
