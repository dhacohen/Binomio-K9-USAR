"""Reduce las piezas densas a mallas ligeras, reparte sus texturas y hornea relieve, posicion y oclusion.

Uso: python hornear.py equipo.npz carpeta [tamano]
Deja carpeta/bajo.npz (mallas con uv) y normal.npy, pos.npy, nobj.npy, ao.npy, pieza.npy para pintar.py
"""
import sys, os
import numpy as np, bpy, bmesh, mathutils
D = np.load(sys.argv[1]); OUT = sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 2048; os.makedirs(OUT, exist_ok=True)
#        triangulos, escala de textura
SPEC = {'uniforme': (6400, 1.0), 'chaleco': (3600, 1.15), 'braga': (800, .9), 'cinturon': (900, .8), 'rodillera': (420, .9), 'bota': (900, 1.1), 'guante': (1300, 1.1), 'casco': (2600, 1.25), 'lampara': (900, 1.0), 'gafas': (900, 1.1), 'correa': (420, .8), 'radio': (420, 1.0), 'mano': (1100, 1.0)}
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
B = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'


def ctx(o): return bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o])


def only(*os_):
    bpy.ops.object.select_all(action='DESELECT')
    for o in os_: o.select_set(True)
    bpy.context.view_layer.objects.active = os_[-1]


hi, lo = {}, {}
for n, (tris, sca) in SPEC.items():
    p, f = B(D[n]).astype(float), D[n + '_caras']
    me = bpy.data.meshes.new(n); me.from_pydata(p.tolist(), [], f.tolist()); me.shade_smooth()
    h = bpy.data.objects.new(n + '_alto', me); sc.collection.objects.link(h); hi[n] = h
    if n == 'casco':  # malla baja propia, de anillos: borde limpio
        ml = bpy.data.meshes.new('casco_b'); ml.from_pydata(B(D['casco_bajo']).astype(float).tolist(), [], D['casco_bajo_caras'].tolist()); ml.shade_smooth()
    l = bpy.data.objects.new(n, ml if n == 'casco' else me.copy()); sc.collection.objects.link(l); lo[n] = l
    if n not in ('uniforme', 'casco'):
        m = l.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 6 if n == 'casco' else 3
        with ctx(l): bpy.ops.object.modifier_apply(modifier='s')
    if n == 'chaleco':  # la cara de adentro no se ve nunca: esos triangulos rinden mas por fuera
        bm = bmesh.new(); bm.from_mesh(l.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); C = mathutils.Vector((0, float(-D['C'][2]), float(D['C'][1]))); kill = []
        for q in bm.faces:
            c = q.calc_center_median(); r = c - C if n == 'casco' else mathutils.Vector((c.x, c.y, 0))
            if q.normal.dot(r.normalized()) < -.25 and (n == 'casco' or c.z < 1.42): kill.append(q)
        bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(l.data); bm.free()
    m = l.modifiers.new('d', 'DECIMATE'); m.ratio = 1 if n == 'casco' else min(1, tris / len(l.data.polygons) if n != 'uniforme' else tris / sum(len(q) - 2 for q in f)); m.use_collapse_triangulate = True
    with ctx(l): bpy.ops.object.modifier_apply(modifier='d')
    if n == 'uniforme':  # espesor de la tela: solo en el alto, para que los rayos no se escapen en los bordes
        pass
    only(l); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False) if n != 'chaleco' else None
    bpy.ops.uv.smart_project(angle_limit=np.radians(72), island_margin=.004, area_weight=.4); bpy.ops.object.mode_set(mode='OBJECT')
    print(n, len(f), '->', len(l.data.polygons), flush=True)
for n in SPEC: hi[n].hide_set(True)
# Todas las piezas comparten una textura; cada una con su escala
objs = list(lo.values()); only(*objs)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
for n, l in lo.items():
    u = l.data.uv_layers.active.data; a = np.zeros(len(u) * 2, np.float32); u.foreach_get('uv', a); u.foreach_set('uv', a * SPEC[n][1])
only(*objs); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0022, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')


def image(name): return bpy.data.images.new(name, N, N, alpha=True, float_buffer=True, is_data=True)


img = {k: image(k) for k in ('normal', 'nobj', 'pos', 'ao', 'ao2')}
mats = {}
for n, l in lo.items():
    m = bpy.data.materials.new('b_' + n); m.use_nodes = True; t = m.node_tree.nodes.new('ShaderNodeTexImage'); m.node_tree.nodes.active = t; l.data.materials.clear(); l.data.materials.append(m); mats[n] = (m, t)
pm = bpy.data.materials.new('pos'); pm.use_nodes = True; nt = pm.node_tree; nt.nodes.clear(); o_ = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); g = nt.nodes.new('ShaderNodeNewGeometry'); ad = nt.nodes.new('ShaderNodeVectorMath'); ad.operation = 'ADD'; ad.inputs[1].default_value = (2, 2, 2); nt.links.new(g.outputs['Position'], ad.inputs[0]); nt.links.new(ad.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o_.inputs[0])
for h in hi.values(): h.data.materials.clear(); h.data.materials.append(pm)
w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = .12
piece = np.zeros((N, N), np.uint8)
from PIL import Image, ImageDraw
for k, n in enumerate(SPEC):
    h, l = hi[n], lo[n]; h.hide_set(False); m, t = mats[n]
    for x in lo.values(): x.hide_render = x is not l
    for q in hi.values(): q.hide_render = q is not h
    only(h, l)
    ext = .012 if n in ('uniforme', 'chaleco', 'casco') else .006
    for typ, key, smp in (('NORMAL', 'normal', 1), ('NORMAL', 'nobj', 1), ('EMIT', 'pos', 1), ('AO', 'ao', 24), ('AO', 'ao2', 24)):
        if key == 'ao2' and n not in ('uniforme', 'bota', 'mano'): continue
        t.image = img[key]; sc.cycles.samples = smp
        if typ == 'AO':
            for q, x in hi.items(): q_ = x; q_.hide_render = (q == 'mano') != (n == 'mano') and q in ('mano', 'guante') or (key == 'ao2' and q not in ('uniforme', 'bota', 'mano'))
        bpy.ops.object.bake(type=typ, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ext * 2.2, use_clear=False, margin=6, margin_type='EXTEND', normal_space='OBJECT' if key == 'nobj' else 'TANGENT')
    h.hide_set(True)
    im = Image.new('L', (N, N)); dr = ImageDraw.Draw(im); u = np.zeros(len(l.data.loops) * 2, np.float32); l.data.uv_layers.active.data.foreach_get('uv', u); u = u.reshape(-1, 3, 2)
    for tri in u: dr.polygon([(x * N, (1 - y) * N) for x, y in tri], fill=1, outline=1)
    piece[np.array(im) > 0] = k + 1
    print('horneado', n, flush=True)
np.save(OUT + '/pieza.npy', piece)
for k, i in img.items():
    a = np.zeros(N * N * 4, np.float32); i.pixels.foreach_get(a); a = a.reshape(N, N, 4)[::-1]; np.save(OUT + f'/{k}.npy', a[..., :3].astype(np.float32) if k[:2] != 'ao' else a[..., 0].astype(np.float32))
d = {}
from scipy.spatial import cKDTree
for n, l in lo.items():
    me = l.data; c = np.zeros(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', c); p = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', p); p = p.reshape(-1, 3); p = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
    nn = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('normal', nn); nn = nn.reshape(-1, 3); nn = np.stack([nn[:, 0], nn[:, 2], -nn[:, 1]], 1)
    u = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', u); u = u.reshape(-1, 2)
    q = np.concatenate([c[:, None], np.round(u * 8192).astype(np.int64)], 1); uq, inv = np.unique(q, axis=0, return_inverse=True); vi = uq[:, 0]
    uv = np.zeros((len(uq), 2)); uv[inv.ravel()] = u
    _, near = cKDTree(D[n]).query(p); d[n] = p[vi]; d[n + '_n'] = nn[vi]; d[n + '_uv'] = uv; d[n + '_f'] = inv.reshape(-1, 3); d[n + '_w'] = D[n + '_pesos'][near][vi]
np.savez_compressed(OUT + '/bajo.npz', **d); print('fin')
