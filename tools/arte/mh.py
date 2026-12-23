"""Cuerpos de MakeHuman (CC0) llevados al esqueleto del juego.

Lee los paquetes de datos (malla base, morfologias, pieles, ropa) y entrega vertices en metros, con y hacia
arriba y la cara hacia +z, ya en la postura de reposo del juego: brazos abajo, pies al ancho de la cadera.
"""
import gzip, json, os, struct
import numpy as np

DATA = os.environ.get('MH_DATA', '/root/work/assets/npm/x/ara3d-data/package/assets')
_T = {'Uint32Array': np.uint32, 'Uint16Array': np.uint16, 'Uint8Array': np.uint8, 'Float32Array': np.float32}


def pack(name):
    b = open(os.path.join(DATA, name), 'rb').read()
    if b[:2] == b'\x1f\x8b':
        b = gzip.decompress(b)
    n = struct.unpack('<I', b[4:8])[0]
    h = json.loads(b[8:8 + n])
    a = {x['name']: np.frombuffer(b, _T[x['type']], x['length'], 8 + n + x['offset']) for x in h['arrays']}
    return h['meta'], a


META, BASE = pack('base.pack')
V0 = BASE['positions'].reshape(-1, 3).astype(np.float64)
FACES, FACE_UV, UV = BASE['faceVerts'].reshape(-1, 4), BASE['faceUVs'].reshape(-1, 4), BASE['uvs'].reshape(-1, 2)
# Las mallas auxiliares (mallas de medias, falda, pelo) solo estan en el .obj oficial
OBJ = os.environ.get('MH_OBJ', '/home/claude/makehumancommunity/mpfb2/src/mpfb/data/3dobjs/base.obj')
ALL_FACES = np.array([[int(x.split('/')[0]) - 1 for x in l.split()[1:]] for l in open(OBJ) if l.startswith('f ') and len(l.split()) == 5])
_tm, _ta = pack('targets.pack')
_t_idx = _ta['idx']
_t_xyz = [(_ta[c + 'lo'].astype(np.int32) | (_ta[c + 'hi'].astype(np.int32) << 8)).astype(np.uint16).view(np.int16) for c in 'xyz']
TARGETS = _tm['targets']


def delta(name):
    o, n, s = TARGETS[name]
    d = np.zeros_like(V0)
    if n:  # indices y valores guardan solo la diferencia con el anterior
        d[np.cumsum(_t_idx[o:o + n].astype(np.int64))] = np.cumsum(np.stack([c[o:o + n] for c in _t_xyz], 1).astype(np.int64), 0) * s
    return d


def character(gender=1.0, age=0.3, muscle=0.6, weight=0.5, height=0.5, race=(0.6, 0.4, 0.0), ideal=0.4, extra=None):
    """race: europeo, asiatico, africano. age: 0 joven, 1 mayor. extra: morfologias de cara y cuerpo."""
    v = V0.copy()
    mix = lambda x, n: {f'min{n}': max(0, 1 - 2 * x), f'average{n}': 1 - abs(2 * x - 1), f'max{n}': max(0, 2 * x - 1)}
    G, A = {'male': gender, 'female': 1 - gender}, {'young': 1 - age, 'old': age}
    M, W = mix(muscle, 'muscle'), mix(weight, 'weight')
    R = dict(zip(('caucasian', 'asian', 'african'), race))
    H = {'minheight': max(0, 1 - 2 * height), 'maxheight': max(0, 2 * height - 1)}
    for g, wg in G.items():
        for a, wa in A.items():
            for r, wr in R.items():
                if wg * wa * wr > 1e-3:
                    v += delta(f'macrodetails/{r}-{g}-{a}') * wg * wa * wr
            for m, wm in M.items():
                for w, ww in W.items():
                    k = wg * wa * wm * ww
                    if k < 1e-3:
                        continue
                    n = f'{g}-{a}-{m}-{w}'
                    if f'macrodetails/universal-{n}' in TARGETS:
                        v += delta(f'macrodetails/universal-{n}') * k
                    for h, wh in H.items():
                        if wh > 0 and f'macrodetails/height/{n}-{h}' in TARGETS:
                            v += delta(f'macrodetails/height/{n}-{h}') * k * wh
                    if ideal > 0 and f'macrodetails/proportions/{n}-idealproportions' in TARGETS:
                        v += delta(f'macrodetails/proportions/{n}-idealproportions') * k * ideal
    for n, k in (extra or {}).items():
        both = [n] if n in TARGETS else [n.replace('/x-', '/l-'), n.replace('/x-', '/r-')]
        for q in both:
            v += delta(q) * k
    return v


def joint(v, name):
    return v[META['joints'][name]].mean(0)


def proxy(name, v):
    """Prenda o pieza ajustada al cuerpo v (en unidades de MakeHuman)."""
    m, a = pack(f'proxies/{name}.pack')
    refs, w, off = a['refs'].reshape(-1, 3), a['weights'].reshape(-1, 3), a['offsets'].reshape(-1, 3)
    s = np.array([abs(v[p, i] - v[q, i]) / d for i, (p, q, d) in enumerate(m['scale'])]) if m.get('scale') else np.ones(3)
    p = (v[refs] * w[..., None]).sum(1) + off * s
    faces, fuv, o = [], [], 0
    for n in a['faceSizes'].tolist():
        faces.append(a['faceVerts'][o:o + n]); fuv.append(a['faceUVs'][o:o + n]); o += int(n)
    W = np.zeros((len(p), len(BONES)))
    for k in range(3):
        W += GAME_W[refs[:, k]] * np.clip(w[:, k:k + 1], 0, None)
    return dict(p=p, faces=faces, fuv=fuv, uv=a['uvs'].reshape(-1, 2), w=W / W.sum(1, keepdims=True), meta=m, hide=a.get('deleteVerts'))


# --- Esqueleto del juego -------------------------------------------------------------------------------------
BONES = ['pelvis', 'spine', 'chest', 'head'] + [f'{b}{k}' for k in 'LR' for b in ('thigh', 'shin', 'foot', 'arm', 'fore', 'hand', 'fing')]
EYE = np.array([0, 1.639, .064])  # punto medio entre los ojos
HAND = np.array([-0.145, -0.966, 0.2126])
REST = {'pelvis': (0, .93, 0), 'spine': (0, 1.0, -.01), 'chest': (0, 1.22, -.01), 'head': (0, 1.545, .006)}
for _k, _s in (('L', -1), ('R', 1)):
    REST.update({f'thigh{_k}': (_s * .09, .91, 0), f'shin{_k}': (_s * .108, .5, .02), f'foot{_k}': (_s * .118, .13, -.024), f'arm{_k}': (_s * .186, 1.42, -.012),
                 f'fore{_k}': (_s * .255, 1.145, -.035), f'hand{_k}': (_s * .262, .9, .05), f'fing{_k}': (_s * (.262 + HAND[0] * .088), .9 + HAND[1] * .088, .05 + HAND[2] * .088)})
REST = {k: np.array(v, float) for k, v in REST.items()}


def _game_bone(n):
    side = {'L': 'R', 'R': 'L'}.get(n[-1]) if n[-2:-1] == '.' else None  # el lado +x del juego se llama R
    s = n.split('.')[0]
    if s.startswith('finger1'): return f'hand{side}'
    if s.startswith('finger'): return f'fing{side}'
    if s.startswith(('metacarpal', 'wrist')): return f'hand{side}'
    if s.startswith('lowerarm'): return f'fore{side}'
    if s.startswith('upperarm'): return f'arm{side}'
    if s.startswith('shoulder'): return f'arm{side}*'
    if s.startswith(('foot', 'toe')): return f'foot{side}'
    if s.startswith('lowerleg'): return f'shin{side}'
    if s.startswith('upperleg'): return f'thigh{side}'
    if s in ('root', 'pelvis', 'spine05'): return 'pelvis'
    if s == 'spine04': return 'spine'
    if s in ('spine03', 'spine02', 'spine01', 'breast', 'clavicle'): return 'chest'
    if s == 'neck01': return 'neck'
    return 'head'


def _weights():
    W = np.zeros((len(V0), len(BONES)))
    ix = {b: i for i, b in enumerate(BONES)}
    names = [_game_bone(b['name']) for b in META['bones']]
    off, wb, wv = BASE['wOff'], BASE['wBone'], BASE['wVal']
    for i in range(len(V0)):
        for k in range(off[i], off[i + 1]):
            b, w = names[wb[k]], wv[k]
            if b == 'neck': W[i, ix['chest']] += w * .55; W[i, ix['head']] += w * .45
            elif b.endswith('*'): W[i, ix[b[:-1]]] += w * .45; W[i, ix['chest']] += w * .55
            else: W[i, ix[b]] += w
    s = W.sum(1, keepdims=True); s[s == 0] = 1
    return W / s


GAME_W = _weights()


def mh_joints(v):
    j = lambda n: joint(v, n)
    J = {'pelvis': (j('upperleg01.L____head') + j('upperleg01.R____head')) / 2, 'spine': j('spine04____head'), 'chest': j('spine03____head'), 'head': j('head____head')}
    for k, m in (('L', 'R'), ('R', 'L')):
        J.update({f'thigh{k}': j(f'upperleg01.{m}____head'), f'shin{k}': j(f'lowerleg01.{m}____head'), f'foot{k}': j(f'foot.{m}____head'), f'arm{k}': j(f'upperarm01.{m}____head'),
                  f'fore{k}': j(f'lowerarm01.{m}____head'), f'hand{k}': j(f'wrist.{m}____head'), f'fing{k}': j(f'finger3-1.{m}____head')})
    return J


def _frame(y, pole):
    y = y / np.linalg.norm(y); z = pole - y * pole.dot(y); z /= np.linalg.norm(z)
    return np.stack([np.cross(y, z), y, z], 1)


def pose_matrices(v, t=1.0):
    """Matriz 4x4 por hueso, de MakeHuman al reposo del juego. t<1 deja los brazos a medio bajar."""
    J = mh_joints(v)
    ground = v[:13380, 1].min()
    eye = (joint(v, 'eye.L____head') + joint(v, 'eye.R____head')) / 2
    s = EYE[1] / (eye[1] - ground)
    for sd in 'LR':  # el tobillo del juego esta mas alto, a la altura de la bota
        a, k = J['foot' + sd], J['shin' + sd]
        J['foot' + sd] = a + (k - a) * ((REST['footR'][1] / s + ground - a[1]) / (k[1] - a[1]))
    out = {}
    fz = np.array([0, 0, 1.0])

    def rigid(R, a, b, sc=s):
        m = np.eye(4); m[:3, :3] = R * sc; m[:3, 3] = b - R @ a * sc
        return m
    # Tronco: solo se mueve; la escala vertical reparte la diferencia entre juntas
    T = {}
    for b in ('pelvis', 'spine', 'chest', 'head'):
        T[b] = REST[b]
    base = np.array([0, ground, J['pelvis'][2]])
    for b in ('pelvis', 'spine', 'chest'):
        a = J[b].copy(); a[0] = 0
        out[b] = rigid(np.eye(3), a, np.array([0, (a[1] - ground) * s, REST[b][2]]))
    out['head'] = rigid(np.eye(3), eye * [0, 1, 1], EYE)
    pel = J['pelvis'].copy(); pel[0] = 0
    out['pelvis'] = rigid(np.eye(3), pel, np.array([0, REST['thighR'][1], 0]))
    k = (REST['armR'][1] - REST['thighR'][1]) / ((J['armR'][1] - pel[1]) * s)
    for b in ('spine', 'chest'):
        a = J[b].copy(); a[0] = 0
        out[b] = rigid(np.eye(3), a, np.array([0, REST['thighR'][1] + (a[1] - pel[1]) * s * k, REST[b][2] + 0.002]))
    for sd in 'LR':
        for chain, pole in ((('thigh', 'shin', 'foot'), fz), (('arm', 'fore', 'hand', 'fing'), None)):
            for i, b in enumerate(chain):
                a, ga = J[b + sd], REST[b + sd]
                if b == 'foot':
                    out[b + sd] = rigid(np.eye(3), a, ga); continue
                if i + 1 < len(chain):
                    d, gd = J[chain[i + 1] + sd] - a, REST[chain[i + 1] + sd] - ga
                else:
                    d, gd = a - J['hand' + sd], REST['fing' + sd] - REST['hand' + sd]
                if chain[0] == 'arm':
                    # En la postura de MakeHuman la palma mira abajo y adelante; en reposo mira al muslo
                    m = {'R': 'L', 'L': 'R'}[sd]
                    across = joint(v, f'finger2-1.{m}____head') - joint(v, f'finger5-1.{m}____head')
                    pg = np.array([0, 0, 1.0])
                    pm = {'arm': pg, 'fore': pg * .55 + across / np.linalg.norm(across) * .45}.get(b, across)
                    if t < 1:
                        q = d / np.linalg.norm(d) * (1 - t) + gd / np.linalg.norm(gd) * t
                        gd = q / np.linalg.norm(q) * np.linalg.norm(gd)
                else:
                    pm = pg = pole
                L = np.linalg.norm(gd) / (np.linalg.norm(d) * s) if i + 1 < len(chain) else 1
                if t < 1 and i > 0 and chain[0] == 'arm':
                    p = out[chain[i - 1] + sd]; ga = p[:3, :3] @ a + p[:3, 3]
                R = _frame(gd, pg) @ np.diag([1, L, 1]) @ _frame(d, pm).T
                out[b + sd] = rigid(R, a, ga)
    return np.stack([out[b] for b in BONES]), s


def skin(p, w, M):
    h = np.concatenate([p, np.ones((len(p), 1))], 1)
    return np.einsum('vb,bij,vj->vi', w, M[:, :3, :], h)
