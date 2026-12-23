"""Uniforme de trabajo simulado como tela sobre un cuerpo de MakeHuman, para que los pliegues salgan de la fisica.

Uso: python ropa.py salida.npz [cuadros] [mujer]
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from scipy.spatial import cKDTree
import mh

out = sys.argv[1]; FR = int(sys.argv[2]) if len(sys.argv) > 2 else 60; W = 'mujer' in sys.argv
QUADS = 8500
B = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)   # a ejes de Blender
G = lambda p: np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)   # y de vuelta
v = mh.character(gender=0, age=.3, muscle=.6, weight=.55, height=.6) if W else mh.character(gender=1, age=.3, muscle=.62, weight=.6, height=.55)
M1, s = mh.pose_matrices(v); M0, _ = mh.pose_matrices(v, .3)
P1, P0 = mh.skin(v, mh.GAME_W, M1), mh.skin(v, mh.GAME_W, M0)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def obj(name, p, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(B(p).tolist(), [], [list(map(int, f)) for f in faces])
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o


def arrays(me):
    p = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', p)
    n = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('normal', n)
    return p.reshape(-1, 3).astype(float), n.reshape(-1, 3).astype(float)


def apply(o, m):
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=m.name)


keep = [q for q in mh.FACES if q.max() < 13380]
body = obj('cuerpo', P0[:13380], keep)
body.shape_key_add(name='a'); k = body.shape_key_add(name='b')
k.data.foreach_set('co', B(P1[:13380]).astype(np.float32).ravel())
k.value = 0; k.keyframe_insert('value', frame=4); k.value = 1; k.keyframe_insert('value', frame=int(FR * .5))
body.modifiers.new('c', 'COLLISION'); body.collision.thickness_outer = .004; body.collision.cloth_friction = 14

# Mono holgado: el volumen del cuerpo inflado y vuelto a mallar con cuadros parejos que siguen el cuerpo
R = mh.GAME_W.copy(); ix = {b: i for i, b in enumerate(mh.BONES)}
rest = np.einsum('vij,vj->vi', np.linalg.inv(np.einsum('vb,bij->vij', R[:13380], M0)), np.c_[P0[:13380], np.ones(13380)])[:, :3]
suit = obj('uniforme', P0[:13380], keep); Rt = R[:13380]
puff = .014 + .013 * Rt[:, [ix[b + q] for b in ('shin', 'thigh', 'arm', 'fore') for q in 'LR']].sum(1) + .006 * Rt[:, ix['chest']]
puff *= 1 - .7 * Rt[:, [ix[b + q] for b in ('hand', 'fing') for q in 'LR']].sum(1)
_, n0 = arrays(suit.data)
suit.data.vertices.foreach_set('co', (B(P0[:13380]) + n0 * puff[:, None]).astype(np.float32).ravel())
m = suit.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .008; apply(suit, m)
m = suit.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 30; apply(suit, m)
with bpy.context.temp_override(object=suit, active_object=suit, selected_objects=[suit], selected_editable_objects=[suit]):
    print('quadriflow', bpy.ops.object.quadriflow_remesh(use_mesh_symmetry=False, use_preserve_boundary=True, mode='FACES', target_faces=QUADS, seed=3), len(suit.data.vertices), flush=True)
m = suit.modifiers.new('d', 'SUBSURF'); m.levels = 1; apply(suit, m)
p, _ = arrays(suit.data)
d, i = cKDTree(P0[:13380]).query(G(p), k=10)
w = 1 / (d + .004) ** 2; w /= w.sum(1, keepdims=True); wt = (R[i] * w[..., None]).sum(1); wt /= wt.sum(1, keepdims=True)
back = np.linalg.inv(np.einsum('vb,bij->vij', wt, M0))
raw = np.einsum('vij,vj->vi', back, np.c_[G(p), np.ones(len(p))])[:, :3]
end = mh.skin(raw, wt, M1)
# Se corta en punos, cuello y tobillos, medido en la postura final
side = np.sign(end[:, 0]); along = np.zeros(len(p))
for q, sg in (('L', -1), ('R', 1)):
    a, b = mh.REST['fore' + q], mh.REST['hand' + q]; dd = (b - a) / np.linalg.norm(b - a)
    k_ = wt[:, [ix['fore' + q], ix['hand' + q], ix['fing' + q]]].sum(1) > .5; along[k_] = ((end[k_] - b) @ dd)
neck = (end[:, 1] - 1.51 + end[:, 2] * .3) > 0
cut = (along > .004) | (neck & (np.hypot(end[:, 0], end[:, 2] + .01) < .1)) | (end[:, 1] < .082)
bm = bmesh.new(); bm.from_mesh(suit.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[j] for j in np.where(cut)[0]], context='VERTS')
ids = np.where(~cut)[0]
bm.verts.ensure_lookup_table(); comp = -np.ones(len(bm.verts), int); nc = 0
for x in bm.verts:
    if comp[x.index] >= 0: continue
    st = [x]; comp[x.index] = nc
    while st:
        for e in st.pop().link_edges:
            for z in e.verts:
                if comp[z.index] < 0: comp[z.index] = nc; st.append(z)
    nc += 1
big = np.bincount(comp).argmax(); bmesh.ops.delete(bm, geom=[x for x in bm.verts if comp[x.index] != big], context='VERTS'); ids = ids[comp == big]
bm.verts.ensure_lookup_table(); edge = np.array([x.is_boundary for x in bm.verts])
for r in range(2):
    e2 = edge.copy()
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        if edge[a] or edge[b]: e2[a] = e2[b] = True
    edge = e2
bm.to_mesh(suit.data); bm.free()
end, wt = end[ids], wt[ids]
N = len(ids); print('vertices', N, flush=True)
# Cinturon: anillo sujeto y un poco mas cenido
waist = np.abs(end[:, 1] - .985 - .02 * (end[:, 2] < 0)) < .016
arm = wt[:, [ix[b + q] for b in ('arm', 'fore', 'hand') for q in 'LR']].sum(1) > .5; waist &= ~arm
body_xy = cKDTree(P1[:13380]); dist, _ = body_xy.query(end[waist]); c = np.array([0, 0, end[waist][:, 2].mean()])
r = end[waist] - c; r[:, 1] = 0; end[waist] -= r / np.linalg.norm(r, axis=1, keepdims=True) * np.maximum(0, dist - .009)[:, None]
pin = suit.vertex_groups.new(name='pin')
pin.add([int(j) for j in np.where(edge)[0]], 1.0, 'REPLACE'); pin.add([int(j) for j in np.where(waist & ~edge)[0]], .97, 'REPLACE')
# Mas tela a lo largo de mangas y piernas, donde de verdad se arruga
grow = np.clip(.25 + 1.0 * wt[:, [ix[b + q] for b in ('shin', 'fore') for q in 'LR']].sum(1) + .55 * wt[:, [ix[b + q] for b in ('thigh', 'arm') for q in 'LR']].sum(1), 0, 1)
gg = suit.vertex_groups.new(name='talla')
for lv in np.unique((grow * 16).round()): gg.add([int(j) for j in np.where((grow * 16).round() == lv)[0]], float(lv / 16), 'REPLACE')
suit.shape_key_add(name='a'); k = suit.shape_key_add(name='b'); k.data.foreach_set('co', B(end).astype(np.float32).ravel())
k.value = 0; k.keyframe_insert('value', frame=4); k.value = 1; k.keyframe_insert('value', frame=int(FR * .5))
c = suit.modifiers.new('tela', 'CLOTH'); t = c.settings
t.quality = 8; t.mass = .3; t.tension_stiffness = t.compression_stiffness = 30; t.shear_stiffness = 12; t.bending_stiffness = 1.6
t.tension_damping = t.compression_damping = 15; t.shear_damping = 10; t.bending_damping = 1; t.air_damping = 1.5
t.vertex_group_mass = 'pin'; t.pin_stiffness = 1; t.vertex_group_shrink = 'talla'; t.shrink_min = -.03; t.shrink_max = -.165
cc = c.collision_settings; cc.collision_quality = 3; cc.distance_min = .004; cc.use_self_collision = True; cc.self_distance_min = .003
c.point_cache.frame_start = 1; c.point_cache.frame_end = FR
sc.frame_start, sc.frame_end = 1, FR
for fr in range(1, FR + 1):
    sc.frame_set(fr)
    if fr % 10 == 0: print('cuadro', fr, flush=True)
e = suit.evaluated_get(bpy.context.evaluated_depsgraph_get()).data; p, _ = arrays(e)
q = np.zeros(len(e.polygons) * 4, np.int32); e.polygons.foreach_get('vertices', q)
np.savez_compressed(out, cuerpo=P1[:13380], cuerpo_caras=np.array(keep), uniforme=G(p), uniforme_caras=q.reshape(-1, 4), uniforme_pesos=wt, v=v)
print('listo')
