"""Equipo del rescatista sobre el uniforme ya simulado: chaleco, botas, guantes, rodilleras, cinturon, casco, lampara y gafas.

Uso: python equipo.py ropa.npz salida.npz
Cada pieza sale como malla densa cerrada (piezas/pieza_caras/pieza_pesos); hornear.py la reduce y le saca texturas.
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes
import mh

ix = {b: i for i, b in enumerate(mh.BONES)}


def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k): return -smin(-a, -b, k)


def ell(P, c, r):
    q = (P - np.array(c)) / np.array(r); k = np.linalg.norm(q, axis=-1); g = np.linalg.norm(q / np.array(r), axis=-1)
    return k * (k - 1) / np.maximum(g, 1e-6)


def rot(P, c, ax, ang):
    q = P - np.array(c); a, b = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[ax]; o = q.copy(); s, k = np.sin(ang), np.cos(ang)
    o[..., a] = q[..., a] * k + q[..., b] * s; o[..., b] = -q[..., a] * s + q[..., b] * k; return o


def box(Q, r, e):
    d = np.abs(Q) - np.array(r) + e; return np.linalg.norm(np.maximum(d, 0), axis=-1) + np.minimum(d.max(-1), 0) - e


def cap(P, a, b, r0, r1=None):
    a, b = np.array(a, float), np.array(b, float); r1 = r0 if r1 is None else r1
    h = np.clip(((P - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(P - a - h[..., None] * (b - a), axis=-1) - (r0 + (r1 - r0) * h)


def path(P, pts, r, k=.004):
    r = r if hasattr(r, '__len__') else [r] * len(pts); d = None
    for i in range(len(pts) - 1):
        c = cap(P, pts[i], pts[i + 1], r[i], r[i + 1]); d = c if d is None else smin(d, c, k)
    return d


def grid(lo, hi, st):
    ax = [np.arange(l, h + st, st) for l, h in zip(lo, hi)]; return np.stack(np.meshgrid(*ax, indexing='ij'), -1)


def mesh(f, lo, hi, st, blur=0):
    P = grid(lo, hi, st); d = f(P)
    if blur: d = gaussian_filter(d, blur)
    d[[0, -1]] = np.maximum(d[[0, -1]], st); d[:, [0, -1]] = np.maximum(d[:, [0, -1]], st); d[:, :, [0, -1]] = np.maximum(d[:, :, [0, -1]], st)
    v, t, _, _ = marching_cubes(d, 0, spacing=(st,) * 3, gradient_direction='ascent'); return v + np.array(lo), t


def shell(f, C, U=60, V=20):
    """Malla baja del casco por rayos desde el centro: borde parejo y anillos regulares, con el labio hacia adentro."""
    ph = np.arange(U) / U * 2 * np.pi; T = np.linspace(np.pi / 2, -.55, 260); r = np.arange(.2, .06, -.0006)
    D = lambda t, p_: np.stack(np.broadcast_arrays(np.cos(t) * np.sin(p_), np.sin(t), np.cos(t) * np.cos(p_)), -1)
    d = D(T[:, None], ph[None]); hit = np.full(d.shape[:2], np.nan)
    for q in r:
        s = f(C + d * q); m = np.isnan(hit) & (s < 0); hit[m] = q
    low = np.array([T[np.nonzero(~np.isnan(hit[:, k]))[0].max()] for k in range(U)])
    for _ in range(8): low = (np.roll(low, 1) + 2 * low + np.roll(low, -1)) / 4
    from scipy.ndimage import gaussian_filter1d
    pts = []
    for j in range(1, V + 1):
        t = np.pi / 2 + (low - np.pi / 2) * (j / V) ** .92
        row = np.array([np.interp(-t[k], -T[~np.isnan(hit[:, k])], hit[~np.isnan(hit[:, k]), k]) for k in range(U)])
        g = max(0, j / V - .7) / .3  # el borde y la visera, sin escalones
        if g > 0: row = row * (1 - g) + gaussian_filter1d(row, 2.2, mode='wrap') * g
        pts.append(C + D(t, ph) * (row + .0004)[:, None])
    rim = pts[-1]; out_ = rim - C; out_ /= np.linalg.norm(out_, axis=1, keepdims=True)
    pts += [rim - out_ * .005, rim - out_ * .009 + [0, .03, 0]]
    v = np.concatenate([[C + [0, hit[0, 0], 0]]] + pts); F = [(0, 1 + k, 1 + (k + 1) % U) for k in range(U)]
    for j in range(len(pts) - 1):
        for k in range(U):
            a, b = 1 + j * U + k, 1 + j * U + (k + 1) % U; F += [(a, a + U, b + U), (a, b + U, b)]
    return v, np.array(F)


def normals(p, f):
    n = np.zeros_like(p)
    for a, b, c in ((0, 1, 2), (0, 2, 3)) if f.shape[1] == 4 else ((0, 1, 2),):
        fn = np.cross(p[f[:, b]] - p[f[:, a]], p[f[:, c]] - p[f[:, a]])
        for k in (a, b, c): np.add.at(n, f[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def relax(p, f, it, lam=.5):
    k = f.shape[1]; e = np.concatenate([f[:, [i, (i + 1) % k]] for i in range(k)]); e = np.concatenate([e, e[:, ::-1]])
    for _ in range(it):
        s = np.zeros_like(p); c = np.zeros(len(p)); np.add.at(s, e[:, 0], p[e[:, 1]]); np.add.at(c, e[:, 0], 1); p = p + lam * (s / np.maximum(c, 1)[:, None] - p)
    return p


class Skin:
    """Distancia con signo a una superficie abierta, suave."""
    def __init__(self, p, n): self.t, self.p, self.n = cKDTree(p), p, n
    def __call__(self, P, k=6):
        q = P.reshape(-1, 3); d, i = self.t.query(q, k=k, workers=-1); w = 1 / (d + .002) ** 2; w /= w.sum(1, keepdims=True)
        s = ((q[:, None] - self.p[i]) * self.n[i]).sum(-1); return (s * w).sum(1).reshape(P.shape[:-1])


def build(src):
    D = np.load(src); body, suit, W = D['cuerpo'], D['uniforme'].astype(float), D['uniforme_pesos']; F = D['uniforme_caras']
    out = {}

    def put(name, v, f, w): out[name] = v.astype(np.float32); out[name + '_caras'] = f.astype(np.int32); out[name + '_pesos'] = w.astype(np.float32)
    def rigid(n, bone): w = np.zeros((n, len(mh.BONES))); w[:, ix[bone]] = 1; return w
    ts = cKDTree(suit)
    def near(v, wt=W, t=ts, k=8):
        d, i = t.query(v, k=k); q = 1 / (d + .006) ** 2; q /= q.sum(1, keepdims=True); return (wt[i] * q[..., None]).sum(1)
    # Orientacion hacia afuera
    n = normals(suit, F); c = suit * [0, 1, 0]
    if ((suit - c) * n).sum() < 0: F = F[:, ::-1]; n = -n
    arm = W[:, [ix[b + q] for b in ('arm', 'fore', 'hand') for q in 'LR']].sum(1)
    put('uniforme', suit, F, W)

    # --- chaleco: cascaron sobre el torso alisado, con bolsas, cierre y cintas ---
    ps = relax(suit, F, 40); ps = ps + n * .006; ns = normals(ps, F); tor = arm < .5
    torso = Skin(ps[tor & (ps[:, 1] > .9)], ns[tor & (ps[:, 1] > .9)])

    def vest(P):
        d = torso(P); x, y, z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(x); front = z > .0
        # En el costado derecho la manga quedo pegada al torso en la simulacion: se usa el izquierdo reflejado
        k = np.clip((ax - .1) / .04, 0, 1) * (x < 0) * np.clip((y - 1.08) / .06, 0, 1) * np.clip((1.42 - y) / .06, 0, 1); d = d * (1 - k) + torso(np.stack([ax, y, z], -1)) * k
        out_ = .012 + .0016 * np.sin(y * 46 + x * 11) * np.sin(x * 19 + 1)
        t = d - out_
        for cx, cy, hx, hy, h, side in ((-.088, 1.1, .062, .066, .03, 1), (.088, 1.1, .062, .066, .03, 1), (.09, 1.32, .046, .058, .02, 1), (-.092, 1.3, .036, .062, .026, 1), (0, 1.13, .1, .075, .022, -1)):
            rx = np.maximum(np.abs(x - cx) - hx, np.abs(y - cy) - hy)
            face = d - h * np.clip(.55 + .45 * (1 - ((x - cx) / hx) ** 2) ** .5 if False else 1, 0, 1)
            p = smax(rx, face, .012); p = np.where(z * side > 0, p, 1); t = smin(t, p, .003)
            # Solapa
            fl = smax(np.maximum(np.abs(x - cx) - hx - .004, np.abs(y - cy - hy * .62) - hy * .42), d - h - .005, .006); fl = np.where(z * side > 0, fl, 1); t = np.minimum(t, fl)
        # Hombreras y cintas en relieve
        strap = smax(np.abs(ax - .112) - .024, d - .0165, .003); t = np.minimum(t, np.where(y > 1.17, strap, 1))
        for by in (1.035, 1.2):
            t = np.minimum(t, np.where(ax < .19, smax(np.abs(y - by) - .025, d - .0155, .003), 1))
        t = np.where(front, smax(t, .0022 - np.abs(x), .002), t)              # cierre
        zip_ = smax(ax - .0045, d - .0125, .002); t = np.where(front, np.minimum(t, zip_), t)
        t = smax(t, np.minimum(-(d - .001), np.where((y > 1.13) & (y < 1.36), .162 - ax, 1)), .003)  # hueco por dentro; el costado queda macizo donde la manga descansa
        t = smax(t, .985 - y, .004)
        t = smax(t, .098 - np.sqrt(x ** 2 + ((y - 1.555) * (.62 + .25 * (z < 0))) ** 2), .006)
        bk = np.clip(.5 - z / .06, 0, 1); t = smax(t, (.1 + .012 * bk) - np.sqrt(((ax - .232) * (1.12 - .12 * bk)) ** 2 + ((y - 1.4 + .02 * bk) * (.66 - .14 * bk)) ** 2), .006)
        t = smax(t, np.where((z < 0) & (y > 1.12), (((ax / .18) ** 3 + (np.abs(z) / .155) ** 3) ** (1 / 3) - 1) * .16 - .07 * np.clip((y - 1.33) / .1, 0, 1), -1), .004)  # esquina de la espalda, sin seguir a la manga
        return smax(t, ax - .177 - .069 * np.clip((y - 1.33) / .1, 0, 1) - .031 * np.clip((1.1 - y) / .1, 0, 1), .004)
    v, f = largest(*mesh(vest, (-.25, .96, -.24), (.25, 1.56, .26), .0036))
    w = near(v, W[tor], cKDTree(suit[tor])); a_ = [ix['arm' + q] for q in 'LR']; w[:, ix['chest']] += .6 * w[:, a_].sum(1); w[:, a_] *= .4
    put('chaleco', v, f, w)
    vt = Skin(v[::2], normals(v, f)[::2])

    # --- cuello del uniforme (braga) ---
    neck = body[:, 1] > 1.36; nb = normals(body, D['cuerpo_caras']);
    if ((body[neck] - body[neck].mean(0)) * nb[neck]).sum() < 0: nb = -nb
    core = neck & (np.abs(body[:, 0]) < .12); nk = Skin(body[core], nb[core])
    def gaiter(P):
        d = nk(P, 10); y = P[..., 1] + .25 * (P[..., 2] - .01)
        fold = .0035 * np.sin(y * 210 + 2 * np.sin(P[..., 0] * 30) + P[..., 2] * 22)
        return smax(smax(d - .013 - fold, -(d - .001), .003), np.maximum(y - 1.535, 1.472 - P[..., 1]), .006)
    v, f = mesh(gaiter, (-.13, 1.42, -.13), (.13, 1.6, .15), .0036)
    w = np.zeros((len(v), len(mh.BONES))); k = np.clip((v[:, 1] - 1.47) / .1, 0, 1) * .6; w[:, ix['head']] = k; w[:, ix['chest']] = 1 - k
    put('braga', v, f, w)

    # --- cinturon con bolsa y hebilla ---
    low = Skin(ps[tor] - ns[tor] * .006, ns[tor])
    def belt(P):
        d = low(P); x, y, z = P[..., 0], P[..., 1], P[..., 2]; yy = y - .982 + .012 * (z > 0) * 0
        t = smax(smax(d - .009, np.abs(yy) - .021, .003), -(d + .004), .002)
        t = np.minimum(t, smax(np.maximum(np.abs(x) - .03, np.abs(yy) - .026), np.where(z > 0, d - .016, 1), .004))
        for cx, cy, cz, r in ((-.186, .945, -.02, (.026, .06, .048)), (.1, .95, -.118, (.055, .048, .028)), (-.055, .952, -.122, (.042, .058, .026))):
            Q = P - np.array((cx, cy, cz)); b = box(Q, r, .014) + .0012 * np.sin(y * 60); fl = box(Q - np.array((0, r[1] * .55, 0)), (r[0] + .004, r[1] * .42, r[2] + .004), .012); t = np.minimum(t, np.minimum(b, fl))
        return t
    v, f = mesh(belt, (-.27, .86, -.21), (.24, 1.03, .21), .0036)
    w = np.zeros((len(v), len(mh.BONES))); w[:, ix['pelvis']] = 1; put('cinturon', v, f, w)

    # --- rodillera derecha (la otra es su espejo) ---
    kn = mh.REST['shinR']; leg = W[:, [ix['thighR'], ix['shinR']]].sum(1) > .5; lk = Skin(relax(suit, F, 12)[leg], n[leg])
    def knee(P):
        d = lk(P); x, y, z = P[..., 0] - kn[0], P[..., 1] - kn[1], P[..., 2] - kn[2]
        pad = np.sqrt((x / .062) ** 2 + (np.abs(y) / .092) ** 2.6); shell = smax(d - .017 + .006 * pad ** 2, (pad - 1) * .06, .008)
        shell = np.where(z > -.01, shell, 1)
        rib = np.where(np.abs(y) < .06, .0022 * np.sin(y * 230), 0); shell = shell - np.maximum(rib, 0) * (pad < .72)
        cupp = smax(d - .024 + .012 * pad ** 2, (np.sqrt((x / .04) ** 2 + ((y - .004) / .058) ** 2) - 1) * .04, .006); shell = smin(shell, np.where(z > 0, cupp, 1), .002)
        st = np.minimum(np.abs(y - .062) - .0125, np.abs(y + .066) - .0125); return smax(np.minimum(shell, smax(st, d - .006, .002)), -(d + .003), .002)
    v, f = mesh(knee, (.0, .37, -.12), (.23, .63, .16), .0034)
    w = near(v); q = [ix[b + 'L'] for b in ('thigh', 'shin', 'foot')]; w[:, q] = 0; w /= w.sum(1, keepdims=True); put('rodillera', v, f, w)

    # --- bota derecha ---
    ank = mh.REST['footR']; ax0, az0 = ank[0], ank[2]
    def boot(P):
        x, y, z = P[..., 0] - ax0, P[..., 1], P[..., 2] - az0; Q = np.stack([x - .012 * np.clip(z / .15, 0, 1), y, z], -1)
        shaft = cap(Q, (0, .17, -.006), (0, .1, -.002), .04, .046); heel = cap(Q, (0, .062, -.026), (0, .058, .03), .044, .046)
        toe = ell(Q, (.0, .05, .125), (.05, .046, .08)); toe2 = cap(Q, (0, .056, .04), (0, .042, .14), .046, .04)
        u = smin(smin(shaft, heel, .045), smin(toe, toe2, .03), .03)
        u = smax(u, y - .195, .006)
        # Lengueta, cordones y costuras
        dz = z - .02; front = np.where(z > 0, 1, 0)
        for i, ly in enumerate((.1, .115, .13, .145)):
            zz = np.interp(ly, (.09, .11, .13, .17), (.088, .064, .05, .044))
            for s in (-1, 1): u = np.minimum(u, cap(Q, (-.021 * s, ly - .006, zz - .004), (.021 * s, ly + .01, zz - .003), .0027))
        rand = smax(np.abs(y - .028) - .012, u - .0035, .003); u = np.minimum(u, rand)
        capt = smax(.112 - z, u - .0026, .002); u = np.minimum(u, np.where(y < .062, capt, 1))
        u = smax(u, .02 - y, .003)
        # Suela con tacos
        w_ = .046 + .012 * np.exp(-((z - .115) / .05) ** 2) - .004 * np.exp(-((z - .03) / .03) ** 2)
        out2 = np.maximum(np.abs(x - .012 * np.clip(z / .15, 0, 1)) - w_, np.maximum(z - .203 + (x / .05) ** 2 * .035, -.074 - z + (x / .05) ** 2 * .02))
        sole = smax(out2, np.maximum(y - .03, .0085 - y), .005); lug = smax(out2 - .0015, np.maximum(y - .02, -y), .003)
        cut = np.minimum(np.abs(((z + .004) % .024) - .012) - .0035, np.abs(x) - .004); lug = smax(lug, -np.where((y < .009), cut, 1), .002); lug = np.where((z > .035) & (z < .058) & (y < .012), .003, lug)
        return smin(u, np.minimum(sole, lug), .002)
    v, f = mesh(boot, (ax0 - .085, -.004, az0 - .1), (ax0 + .09, .215, az0 + .225), .0032)
    w = np.zeros((len(v), len(mh.BONES))); k = np.clip((v[:, 1] - .11) / .06, 0, 1); k = k * k * (3 - 2 * k); w[:, ix['shinR']] = k; w[:, ix['footR']] = 1 - k; put('bota', v, f, w)

    # --- guante derecho: la mano de verdad, un poco mas gruesa ---
    bw = mh.GAME_W[:13380]; hr, ha = mh.REST['handR'], mh.REST['fingR'] - mh.REST['handR']; ha /= np.linalg.norm(ha); fr = mh.REST['handR'] - mh.REST['foreR']; fr /= np.linalg.norm(fr)
    sel = bw[:, [ix['foreR'], ix['handR'], ix['fingR']]].sum(1) > .6; near_h = sel & (((body - hr) @ fr) > -.12); hs = Skin(body[near_h], nb[near_h])
    def glove(P):
        d = hs(P, 5); t = (P - hr) @ fr; g = d - .0032
        cuff = smax(d - .0085, np.abs(t + .035) - .032, .005); g = smin(g, cuff, .004); vel = smax(d - .0105, np.abs(t + .022) - .012, .003); g = np.minimum(g, vel)
        th = (P - hr) @ ha
        # Refuerzo de nudillos por el dorso
        dor = P[..., 0] - hr[0] - (th * mh.HAND[0]); g = smin(g, smax(d - .0062, np.maximum(np.abs(th - .083) - .013, np.where(dor > 0, -1, 1) * .02), .004), .003)
        return smax(g, -(t + .067), .003)
    lo = body[near_h].min(0) - .02; hi = body[near_h].max(0) + .02
    v, f = mesh(glove, lo, hi, .0024)
    lab = largest(v, f); v, f = lab
    d, i = cKDTree(body[near_h]).query(v, k=4); w = bw[near_h][i].mean(1); cu = ((v - hr) @ fr) < -.012; w[cu] = near(v[cu]); w /= w.sum(1, keepdims=True); put('guante', v, f, w)

    # Mano sin guante, para la gente civil
    v, f = largest(*mesh(lambda P: smax(hs(P, 4), -((P - hr) @ fr + .05), .003), lo, hi, .0022)); d, i = cKDTree(body[near_h]).query(v, k=4); w = bw[near_h][i].mean(1); w /= w.sum(1, keepdims=True); put('mano', v, f, w)

    # --- casco, lampara, gafas, correa: en el hueso de la cabeza ---
    skull = body[(body[:, 1] > 1.64)]; top = skull[:, 1].max(); zc = (skull[:, 2].min() + skull[:, 2].max()) / 2 - .006; xr = np.abs(skull[skull[:, 1] > 1.68][:, 0]).max(); zr = (skull[skull[:, 1] > 1.68][:, 2].max() - skull[skull[:, 1] > 1.68][:, 2].min()) / 2
    print('craneo', top.round(3), zc.round(3), xr.round(3), zr.round(3))
    C = np.array([0, top - .092, zc + .004]); Rr = np.array([xr + .026, .124, zr + .029])
    def helmet(P):
        x, y, z = P[..., 0], P[..., 1], P[..., 2] - C[2]; s = ell(P, C, Rr)
        cut = C[1] + .006 - np.maximum(0, -z) * .3 + np.maximum(0, z - .02) * .16
        t = s
        for cx in (-.044, 0, .044):  # nervios
            r = np.abs(x - cx * (1 - .25 * np.abs(z) / .12)) - .0105; t = smin(t, smax(r, s - .0055, .006), .01)
        band = smax(s - .003, np.abs(y - cut - .012) - .011, .003); t = smin(t, band, .003)
        br = smax(ell(P, C + np.array([0, .014 + 0, .034]), Rr * np.array([.99, .3, 1.0]) + np.array([0, 0, .012])), np.abs(y - (C[1] + .016 + .1 * np.maximum(0, z) - .25 * np.maximum(0, z - .1))) - .0065, .004)
        t = smin(t, np.where(z > .03, br, 1), .008)
        t = smax(t, cut - y, .0035)
        for sx in (-1, 1):
            for k in range(3):
                q = np.stack([x - sx * .083, y - (C[1] + .058 + .004 * k), z + .055 - .036 * k], -1); t = smax(t, -(np.linalg.norm(q / np.array([.03, .0052, .0125]), axis=-1) - 1) * .005, .003)
        return smax(t, -(s + .0045), .002)
    v, f = mesh(helmet, C - Rr * [1.15, .75, 1.15] - [0, 0, 0], C + Rr * [1.15, 1.15, 1.35], .0022); put('casco', v, f, rigid(len(v), 'head'))
    v, f = shell(helmet, C); put('casco_bajo', v, f, rigid(len(v), 'head'))
    zf = lambda y_: C[2] + Rr[2] * np.sqrt(max(0, 1 - ((y_ - C[1]) / Rr[1]) ** 2))
    ly, gy = C[1] + .087, C[1] + .052
    def lamp(P):
        Q = rot(P, (0, ly, zf(ly) + .012), 'x', .62); b = box(Q, (.027, .019, .015), .007); lens = np.maximum(np.linalg.norm(Q[..., :2], axis=-1) - .0145, np.abs(Q[..., 2] - .014) - .004); t = np.minimum(b, lens)
        s = ell(P, C, Rr); bandl = smax(np.abs(P[..., 1] - ly + .35 * (P[..., 2] - zf(ly)) * -.35) - .0095, s - .0072, .002); return np.minimum(t, smax(bandl, -(s - .001), .002))
    v, f = mesh(lamp, C - Rr * [1.15, .1, 1.15], C + Rr * [1.15, 1.2, 1.4], .0032); put('lampara', v, f, rigid(len(v), 'head'))
    def goggles(P):
        s = ell(P, C, Rr); x, y = P[..., 0], P[..., 1]; hw = .062; g0 = np.sqrt((np.abs(x) / hw) ** 4 + ((y - gy) / .03) ** 4) ** .5 if False else ((np.abs(x) / hw) ** 4 + ((y - gy) / .021) ** 4) ** .25
        fr_ = smax((g0 - 1) * .03, s - .021 + (x / .076) ** 2 * .008, .006); lens = smax((g0 - .8) * .03, -(s - .0185 + (x / .076) ** 2 * .008), .002); t = smax(fr_, -lens, .002); t = np.where(P[..., 2] > C[2], t, 1)
        st = smax(np.abs(y - gy + .12 * (P[..., 2] - C[2] - .1)) - .012, s - .0068, .002); return smax(np.minimum(t, st), -(s - .001), .002)
    v, f = mesh(goggles, C - Rr * [1.2, .3, 1.2], C + Rr * [1.2, .9, 1.5], .0032); put('gafas', v, f, rigid(len(v), 'head'))
    hd = Skin(body[(body[:, 1] > 1.5) & (np.abs(body[:, 0]) < .1)], nb[(body[:, 1] > 1.5) & (np.abs(body[:, 0]) < .1)])
    chin = body[(body[:, 1] > 1.5) & (body[:, 1] < 1.56) & (body[:, 2] > .04)]; cy = 1.541; 
    def strap(P):
        d = hd(P); x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
        # Dos cintas por lado que se juntan bajo la oreja y siguen a la barbilla
        def line(a, b): a, b = np.array(a), np.array(b); q = np.stack([y, z], -1) - a; e = b - a; h = np.clip((q @ e) / (e @ e), 0, 1); return np.linalg.norm(q - h[..., None] * e, axis=-1) - .0078
        J = (1.572, C[2] + .028); t = np.minimum(line((C[1] + .03, C[2] + .062), J), line((C[1] + .03, C[2] - .07), J)); t = np.where(x > .03, np.minimum(t, line(J, (1.522, C[2] + .075))), line((1.522, C[2] + .02), (1.52, C[2] + .1)))
        t = smax(t, np.abs(d - .0025) - .0015, .001); bk = box(np.stack([x - .062, y - J[0], z - J[1]], -1), (.0045, .008, .007), .002); return np.minimum(t, bk)
    v, f = mesh(strap, (-.1, 1.48, -.09), (.1, 1.72, .15), .0026); put('correa', v, f, rigid(len(v), 'head'))

    # --- radio con microfono, sobre el chaleco ---
    def radio(P):
        d = vt(P); a = P - np.array((-.092, 1.36, 0)); face = np.where(P[..., 2] > .05, d, 1)
        b = smax(np.maximum(np.abs(a[..., 0]) - .026, np.abs(a[..., 1] + .005) - .045), np.abs(face - .012) - .014, .005)
        ant = np.where(P[..., 2] > 0, np.maximum(np.linalg.norm(np.stack([a[..., 0] + .015, face - .014], -1), axis=-1) - .0052, np.abs(a[..., 1] - .085) - .055), 1)
        knob = np.maximum(np.linalg.norm(np.stack([a[..., 0] - .012, face - .014], -1), axis=-1) - .006, np.abs(a[..., 1] - .045) - .01)
        mic = smax(np.maximum(np.abs(P[..., 0] - .055) - .021, np.abs(P[..., 1] - 1.42) - .029), np.abs(face - .013) - .012, .006); cur = np.linspace(0, 1, 90); cab = np.stack([-.075 + .13 * cur + .004 * np.cos(cur * 120), 1.4 + .012 * np.sin(cur * 3.1) - .05 * np.sin(cur * np.pi) + .004 * np.sin(cur * 120), 0 * cur], 1)
        dc, _ = cKDTree(cab[:, :2]).query(P[..., :2].reshape(-1, 2)); cable = np.hypot(dc.reshape(face.shape), face - .006) - .0026
        return np.minimum(np.minimum(np.minimum(b, ant), np.minimum(knob, mic)), cable)
    v, f = mesh(radio, (-.14, 1.28, .04), (.1, 1.52, .27), .003); w = np.zeros((len(v), len(mh.BONES))); w[:, ix['chest']] = 1; put('radio', v, f, w)
    out['cuerpo'], out['cuerpo_caras'] = D['cuerpo'], D['cuerpo_caras']; out['C'], out['Rr'] = C, Rr
    return out


def largest(v, f):
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]]]); _, l = connected_components(coo_matrix((np.ones(len(e)), e.T), (len(v),) * 2)); b = np.bincount(l).argmax(); k = l == b; r = np.cumsum(k) - 1
    return v[k], r[f[k[f[:, 0]]]]


if __name__ == '__main__':
    o = build(sys.argv[1]); np.savez_compressed(sys.argv[2], **o)
    for k in o:
        if k + '_caras' in o: print(k, len(o[k]), len(o[k + '_caras']), o[k].min(0).round(3), o[k].max(0).round(3))
