"""Junta cuerpo y cabezas en un solo archivo compacto para el juego, con dos niveles de detalle.

Uso: python exportar.py carpeta_horno carpeta_cabezas salida.bin [manta.npz]
Formato: 'K9P1', largo del encabezado JSON, encabezado y datos (posiciones int16, normales int8, uv uint16).
"""
import sys, os, json, struct
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from scipy.spatial import cKDTree
import mh
H, C, OUT = sys.argv[1:4]
L, D = np.load(H + '/bajo.npz'), np.load(C + '/cabezas.npz')
POS = 1 / 16000
CLASS = {'uniforme': 1, 'chaleco': 2, 'casco': 3, 'mano': 4}
ORDER = ['uniforme', 'bota', 'mano', 'guante', 'braga', 'rodillera', 'cinturon', 'chaleco', 'radio', 'casco', 'correa', 'lampara', 'gafas']
blob, head, off = [], {'pos': POS, 'huesos': mh.BONES, 'mallas': {}}, 0


def data(a):
    global off
    b = a.tobytes(); b += b'\0' * (-len(b) % 4); r = [off, int(a.size), str(a.dtype)]; blob.append(b); off += len(b); return r


def decimate(p, n, uv, f, ratio, guard=None):
    """Colapso de aristas que respeta costuras de textura; devuelve indices del vertice original mas cercano."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    q, inv = np.unique(np.round(p * 1e5).astype(np.int64), axis=0, return_inverse=True); inv = inv.ravel(); first = np.zeros(len(q), int); first[inv] = np.arange(len(p))
    ff = inv[f]; ok = (ff[:, 0] != ff[:, 1]) & (ff[:, 1] != ff[:, 2]) & (ff[:, 0] != ff[:, 2]); ff, f0 = ff[ok], f[ok]
    me = bpy.data.meshes.new('m'); me.from_pydata(p[first].tolist(), [], ff.tolist()); l = me.uv_layers.new(); l.data.foreach_set('uv', uv[f0.ravel()].astype(np.float32).ravel()); assert len(me.polygons) == len(ff)
    me.normals_split_custom_set_from_vertices(n[first].tolist())
    o = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(o); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
    if guard is not None:
        g = o.vertex_groups.new(name='g'); gv = guard[first]
        for lv in np.unique((gv * 10).round()): g.add([int(i) for i in np.where((gv * 10).round() == lv)[0]], float(1 - lv / 10), 'REPLACE')
        m.vertex_group = 'g'; m.vertex_group_factor = 6
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    c = np.zeros(len(e.loops), np.int32); e.loops.foreach_get('vertex_index', c); P = np.zeros(len(e.vertices) * 3, np.float32); e.vertices.foreach_get('co', P); P = P.reshape(-1, 3); U = np.zeros(len(e.loops) * 2, np.float32); e.uv_layers.active.data.foreach_get('uv', U); U = U.reshape(-1, 2)
    key = np.c_[c, np.round(U * 16384).astype(np.int64)]; uq, iv = np.unique(key, axis=0, return_inverse=True); uu = np.zeros((len(uq), 2)); uu[iv.ravel()] = U
    pp = P[uq[:, 0]]; _, near = cKDTree(p).query(pp); return pp, n[near], uu, iv.reshape(-1, 3), near


def mesh(name, p, n, uv, f, w=None, cls=None, morphs=None, parts=None):
    assert len(p) < 65536
    m = {'n': len(p), 'pos': data(np.round(p / POS).astype(np.int16)), 'nor': data(np.c_[np.round(np.clip(n, -1, 1) * 127), np.zeros(len(n)) if cls is None else cls].astype(np.int8)), 'uv': data(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)), 'idx': data(f.astype(np.uint16).ravel())}
    if w is not None:
        o = np.argsort(-w, 1)[:, :4]; q = np.take_along_axis(w, o, 1); q = q / q.sum(1, keepdims=True); b = np.floor(q * 255).astype(int); b[:, 0] += 255 - b.sum(1); o = np.where(b > 0, o, 0); m['hueso'] = data(o.astype(np.uint8)); m['peso'] = data(b.astype(np.uint8))
    if morphs:
        for k, d in morphs.items(): i = np.where(np.linalg.norm(d, axis=1) > 2e-4)[0]; m.setdefault('gestos', {})[k] = [data(i.astype(np.uint16)), data(np.round(d[i] / (POS / 4)).astype(np.int16))]
    if parts: m['partes'] = parts
    head['mallas'][name] = m; print(name, m['n'], 'vertices', len(f), 'triangulos')


flip = [mh.BONES.index(b[:-1] + {'L': 'R', 'R': 'L'}[b[-1]]) if b[-1] in 'LR' else i for i, b in enumerate(mh.BONES)]
for lod, ratio in ((0, 1), (1, .36)):
    A = [[] for _ in range(6)]; parts, nv, nt = {}, 0, 0
    for k in ORDER:
        p, n, uv, f, w = L[k], L[k + '_n'], L[k + '_uv'], L[k + '_f'], L[k + '_w']
        if k == 'chaleco':  # el chaleco cuelga del torso: el brazo apenas lo mueve
            w = w.copy(); ar = [mh.BONES.index(b + q) for b in ('arm', 'fore', 'hand', 'fing') for q in 'LR']; w[:, mh.BONES.index('chest')] += .92 * w[:, ar].sum(1); w[:, ar] *= .08; low = p[:, 1] < 1.36; w[np.ix_(low, [mh.BONES.index('chest')])] += w[np.ix_(low, ar)].sum(1, keepdims=True); w[np.ix_(low, ar)] = 0
        if ratio < 1: p, n, uv, f, near = decimate(p, n, uv, f, ratio); w = w[near]
        sets = [(p, n, f, w)]
        if k in ('bota', 'guante', 'rodillera', 'mano'): sets.append((p * [-1, 1, 1], n * [-1, 1, 1], f[:, ::-1], w[:, flip]))
        t0 = nt
        for p_, n_, f_, w_ in sets:
            for a, x in zip(A, (p_, n_, uv, f_ + nv, w_, np.full(len(p_), CLASS.get(k, 0)))): a.append(x)
            nv += len(p_); nt += len(f_)
        parts[k] = [t0 * 3, (nt - t0) * 3]
    p, n, uv, f, w, c = [np.concatenate(a) for a in A]; mesh(f'cuerpo{lod}', p, n, uv, f, w, c, parts=parts)
bi = {b: i for i, b in enumerate(mh.BONES)}
for who in sorted({k.split('/')[0] for k in D.files}):
    g = lambda k: D[f'{who}/{k}']
    ms = {k: g('g_' + k) for k in ('habla', 'cierra', 'ceno', 'sube')}
    for lod, ratio in ((0, .62), (1, .2)):
        p, n, uv, f, near = decimate(g('p'), g('n'), g('uv'), g('f'), ratio, g('prot') if lod == 0 else g('prot') * .5); w = np.zeros((len(p), len(mh.BONES))); w[:, bi['head']] = g('head')[near]; w[:, bi['chest']] = 1 - g('head')[near]
        mesh(f'{who}{lod}', p, n, uv, f, w, None, {k: d[near] for k, d in ms.items()} if lod == 0 else None)
    ep, ef = g('eyep'), g('eyef'); nn = np.zeros_like(ep)
    for s in (-1, 1): m = ep[:, 0] * s > 0; c = ep[m].mean(0); c[2] = ep[m][:, 2].max() - .0118; q = ep[m] - c; nn[m] = q / np.linalg.norm(q, axis=1, keepdims=True)
    mesh(f'{who}_ojos', ep, nn, g('eyeuv'), ef); head['mallas'][f'{who}_ojos']['iris'] = str(g('eyetex'))
# Pelo suelto para gente sin casco
v = mh.character(1, .3, .62, .6, .55); M, _ = mh.pose_matrices(v)
for k, nm in (('hair_short02', 'pelo_corto'), ('hair_ponytail01', 'pelo_cola')):
    q = mh.proxy(k, v); p = mh.skin(q['p'], q['w'] * 0 + np.eye(len(mh.BONES))[bi['head']], M); F, U, key = [], [], {}
    for a, b in zip(q['faces'], q['fuv']):
        t = [key.setdefault((int(i), int(j)), len(key)) for i, j in zip(a, b)]
        for j in range(1, len(t) - 1): F.append([t[0], t[j], t[j + 1]])
    ks = np.array(list(key)); p, uv, F = p[ks[:, 0]], q['uv'][ks[:, 1]], np.array(F); n = p - [0, 1.655, -.01]; n /= np.linalg.norm(n, axis=1, keepdims=True); mesh(nm, p, n, uv, F)
if len(sys.argv) > 4:
    m = np.load(sys.argv[4]); mesh('manta', m['p'], m['n'], np.zeros((len(m['p']), 2)), m['f'])
j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
open(OUT, 'wb').write(b'K9P1' + struct.pack('<I', len(j)) + j + b''.join(blob)); print(os.path.getsize(OUT) / 1e6, 'MB')
