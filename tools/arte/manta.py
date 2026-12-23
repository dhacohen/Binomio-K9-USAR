"""Manta que cae sobre una persona acostada en la camilla. Uso: python manta.py salida.bin (posiciones y triangulos)."""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, mh
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
v = mh.character(1, .4, .5, .55, .5); M, _ = mh.pose_matrices(v); ix = {b: i for i, b in enumerate(mh.BONES)}
# Brazos cruzados sobre el vientre
def rot(b, ax, a, sub):
    c = M[ix[b]][:3, 3] * 0 + piv[b]; k = np.asarray(ax, float); k /= np.linalg.norm(k); K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); R = np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
    T = np.eye(4); T[:3, :3] = R; T[:3, 3] = c - R @ c
    for s in sub: M[ix[s]] = T @ M[ix[s]]; piv[s] = (T @ np.r_[piv[s], 1])[:3]
piv = {k: p.copy() for k, p in mh.REST.items()}
for k, s in (('L', -1), ('R', 1)):
    ch = [b + k for b in ('arm', 'fore', 'hand', 'fing')]; rot(ch[0], (1, 0, 0), -.25, ch); rot(ch[1], (0, 0, 1), -s * .95, ch[1:]); rot(ch[1], (1, 0, 0), -.75, ch[1:])
    lg = [b + k for b in ('thigh', 'shin', 'foot')]; rot(lg[0], (1, 0, 0), -.10 - (.1 if s > 0 else 0), lg); rot(lg[1], (1, 0, 0), .22, lg[1:]); rot(lg[2], (1, 0, 0), .35, lg[2:])
P = mh.skin(v, mh.GAME_W, M)[:13380]
# Acostado boca arriba: cabeza hacia -z del juego, altura y; en Blender (x, -z, y)
G = np.stack([P[:, 0], P[:, 2] + .06, .93 - P[:, 1]], 1); G[:, 1] -= .055
B = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
def obj(n, p, f):
    me = bpy.data.meshes.new(n); me.from_pydata(p.tolist(), [], [list(map(int, q)) for q in f]); o = bpy.data.objects.new(n, me); sc.collection.objects.link(o); return o
body = obj('c', B(G), [q for q in mh.FACES if q.max() < 13380]); body.modifiers.new('c', 'COLLISION'); body.collision.thickness_outer = .008; body.collision.cloth_friction = 25
bx = [(-.262, -1.3), (.262, -1.3), (.262, 1.3), (-.262, 1.3)]; bed = obj('b', np.array([(x, y, -.045) for x, y in bx]), [[0, 1, 2, 3]]); bed.modifiers.new('c', 'COLLISION'); bed.collision.thickness_outer = .006; bed.collision.cloth_friction = 25
nx, ny = 64, 108; X, Y = np.meshgrid(np.linspace(-.47, .47, nx), np.linspace(-1.0, .56, ny)); rng = np.random.default_rng(2); Z = .34 + .012 * np.sin(X * 9 + Y * 5) + .01 * np.sin(Y * 13)
pts = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1); q = [[j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i] for j in range(ny - 1) for i in range(nx - 1)]
cl = obj('m', pts, q)
# El borde de arriba queda puesto sobre el pecho, a la altura de los hombros
BP = B(G); from scipy.spatial import cKDTree; tr = cKDTree(BP[:, :2]); g = cl.vertex_groups.new(name='pin'); rows = [(ny - 1 - r) * nx + i for r in range(3) for i in range(nx)]; g.add(rows, 1.0, 'REPLACE'); end = pts.copy()
for i in rows:
    x, y = pts[i, 0] * .8, .545 - ((ny - 1 - i // nx) * .0145); near = tr.query_ball_point((x, y), .03); end[i] = (x, y + .012 * np.sin(x * 14), max([-.03] + [BP[j, 2] for j in near]) + .012)
cl.shape_key_add(name='a'); k = cl.shape_key_add(name='b'); k.data.foreach_set('co', end.astype(np.float32).ravel()); k.value = 0; k.keyframe_insert('value', frame=1); k.value = 1; k.keyframe_insert('value', frame=26)
c = cl.modifiers.new('t', 'CLOTH'); t = c.settings; t.vertex_group_mass = 'pin'; t.quality = 6; t.mass = .5; t.tension_stiffness = t.compression_stiffness = 14; t.shear_stiffness = 4; t.bending_stiffness = .7; t.air_damping = 2; t.tension_damping = t.compression_damping = 8; t.shrink_min = -.02
c.collision_settings.collision_quality = 3; c.collision_settings.use_self_collision = True; c.collision_settings.self_distance_min = .005; c.collision_settings.distance_min = .006; c.point_cache.frame_end = 70
sc.frame_end = 70
for f in range(1, 71): sc.frame_set(f)
m = cl.modifiers.new('s', 'SOLIDIFY'); m.thickness = .007; m.offset = 0; d = cl.modifiers.new('d', 'DECIMATE'); d.ratio = .24; d.use_collapse_triangulate = True
e = cl.evaluated_get(bpy.context.evaluated_depsgraph_get()).data; p = np.zeros(len(e.vertices) * 3, np.float32); e.vertices.foreach_get('co', p); p = p.reshape(-1, 3); f = np.array([list(x.vertices) for x in e.polygons]); n = np.zeros(len(p) * 3, np.float32); e.vertices.foreach_get('normal', n); n = n.reshape(-1, 3)
W = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); np.savez(sys.argv[1], p=W(p), n=W(n), f=f); print(len(p), len(f), W(p).min(0), W(p).max(0))
