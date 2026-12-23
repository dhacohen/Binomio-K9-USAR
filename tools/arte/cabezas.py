"""Cabezas distintas para la gente del juego, con piel de foto, cejas, barba, polvo y gestos.

Ninguna copia a una persona real: salen de mezclar las morfologias libres de MakeHuman.
Uso: python cabezas.py carpeta [nombre...]
Deja por cabeza: <nombre>_c.webp, <nombre>_n.webp y cabezas.npz con mallas, ojos y gestos.
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
import mh

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
#       genero edad musculo peso  (europeo, asiatico, africano)  piel, tono RGB, barba, canas, cejas, ojos, semilla
WHO = {
    'guia': (1, .22, .62, .52, (.62, .33, .05), 'young_caucasian_male', (.80, .70, .62), .62, 0, 6, 'darkbrown', 11),
    'jefe': (1, .5, .55, .72, (.7, .25, .05), 'middleage_caucasian_male', (.84, .74, .66), .5, .55, 10, 'brown', 23),
    'marta': (0, .2, .55, .5, (.5, .45, .05), 'young_asian_female', (.86, .76, .68), 0, 0, 1, 'darkbrown', 5),
    'tomas': (1, .12, .6, .45, (.25, .72, .03), 'young_asian_male', (.70, .59, .50), .22, 0, 9, 'blackbrown', 8),
    'luis': (1, .3, .7, .55, (.15, .1, .75), 'middleage_african_male', (.92, .9, .88), .45, 0, 6, 'blackbrown', 31),
    'ana': (0, .4, .5, .58, (.62, .33, .05), 'middleage_caucasian_female', (.82, .71, .62), 0, .1, 4, 'brown', 17),
    'raul': (1, .36, .5, .62, (.45, .5, .05), 'middleage_asian_male', (.74, .63, .54), .85, .1, 9, 'darkbrown', 42),
    'elias': (1, .82, .4, .5, (.55, .42, .03), 'old_caucasian_male', (.80, .69, .60), .55, .9, 10, 'brown', 3),
}
PAIRS = ['nose/nose-hump', 'nose/nose-width1', 'nose/nose-width2', 'nose/nose-width3', 'nose/nose-volume', 'nose/nose-scale-vert', 'nose/nose-flaring', 'nose/nose-point-width', 'chin/chin-width', 'chin/chin-height', 'chin/chin-bones', 'chin/chin-prominent', 'chin/chin-jaw-drop',
         'cheek/x-cheek-bones', 'cheek/x-cheek-volume', 'cheek/x-cheek-inner', 'mouth/mouth-scale-horiz', 'mouth/mouth-lowerlip-volume', 'mouth/mouth-upperlip-volume', 'mouth/mouth-upperlip-height', 'forehead/forehead-nubian', 'head/head-scale-horiz',
         'eyes/x-eye-bag', 'eyes/x-eye-height2', 'eyes/x-eye-scale', 'ears/x-ear-wing', 'ears/x-ear-scale']
SHAPES = ['head/head-oval', 'head/head-round', 'head/head-rectangular', 'head/head-square', 'head/head-triangular', 'head/head-diamond', 'head/head-invertedtriangular']
U0, U1, W0, W1 = .632, 1.0, .148, .826      # isla de la cabeza en la piel de MakeHuman
TW, TH = 752, 1384


def raster(uv, f, attr, w, h):
    """Atributos de vertice interpolados en cada texel."""
    img = np.zeros((h, w, attr.shape[1]), np.float32); hit = np.zeros((h, w), bool); P = uv * [w, -h] + [0, h] - .5
    for t in f:
        a, b, c = P[t]; x0, x1 = int(max(0, np.floor(min(a[0], b[0], c[0])))), int(min(w - 1, np.ceil(max(a[0], b[0], c[0])))); y0, y1 = int(max(0, np.floor(min(a[1], b[1], c[1])))), int(min(h - 1, np.ceil(max(a[1], b[1], c[1]))))
        if x1 < x0 or y1 < y0: continue
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); l0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d; l1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d; l2 = 1 - l0 - l1
        m = (l0 >= -.02) & (l1 >= -.02) & (l2 >= -.02); img[Y[m], X[m]] = l0[m, None] * attr[t[0]] + l1[m, None] * attr[t[1]] + l2[m, None] * attr[t[2]]; hit[Y[m], X[m]] = True
    return img, hit


def spread(img, hit, it=10):
    img, hit = img.copy(), hit.copy()
    for _ in range(it):
        w = gaussian_filter(hit.astype(np.float32), 1.0); f = np.stack([gaussian_filter(img[..., k] * hit, 1.0) for k in range(img.shape[-1])], -1) / np.maximum(w, 1e-4)[..., None]; n = (w > .02) & ~hit; img[n] = f[n]; hit |= n
    return img


def tex(n): return np.asarray(Image.open(f'{mh.DATA}/textures/{n}').convert('RGBA'), np.float32) / 255


def sample(t, uv):
    h, w = t.shape[:2]; x, y = np.clip(uv[..., 0] * w - .5, 0, w - 1.001), np.clip((1 - uv[..., 1]) * h - .5, 0, h - 1.001); xi, yi = x.astype(int), y.astype(int); a, b = (x - xi)[..., None], (y - yi)[..., None]
    return (t[yi, xi] * (1 - a) + t[yi, xi + 1] * a) * (1 - b) + (t[yi + 1, xi] * (1 - a) + t[yi + 1, xi + 1] * a) * b


def noise(P, f, seed):
    r = np.random.default_rng(seed); g = r.random((24, 24, 24)).astype(np.float32); from scipy.ndimage import map_coordinates
    return map_coordinates(g, (P.reshape(-1, 3) * f).T, order=1, mode='wrap').reshape(P.shape[:-1])


def make(name):
    g, age, mus, wei, race, skin, tone, beard, grey, brow, eye, seed = WHO[name]; r = np.random.default_rng(seed)
    ex = {}
    for p in PAIRS: k = np.clip(r.normal(0, .42), -.85, .85); ex[p + ('-incr' if k > 0 else '-decr')] = abs(k)
    for q in r.choice(SHAPES, 2, replace=False): ex[q] = r.uniform(.1, .35)
    v = mh.character(g, age, mus, wei, .55, race, .4, ex); M, s = mh.pose_matrices(v); p = mh.skin(v, mh.GAME_W, M)[:13380]
    # Todos usan el mismo casco: de la frente para arriba, el craneo se acerca a uno comun
    v0 = mh.character(1, .3, .62, .6, .55); M0, _ = mh.pose_matrices(v0); p0 = mh.skin(v0, mh.GAME_W, M0)[:13380]
    t = np.clip((p0[:, 1] - (mh.EYE[1] + .022 - np.clip(.03 - p0[:, 2], 0, .1) * .3)) / .045, 0, 1); t = (t * t * (3 - 2 * t))[:, None] * (p0[:, 1:2] > 1.6); p = p * (1 - t) + p0 * t
    e = f'expression/units/{"caucasian" if race[0] > .4 else "asian" if race[1] > .4 else "african"}/'
    hm = M[mh.BONES.index('head')][:3, :3]
    shapes = {'habla': mh.delta(e + 'mouth-open') * .85, 'cierra': mh.delta(e + 'eye-left-closure') + mh.delta(e + 'eye-right-closure'), 'ceno': mh.delta(e + 'eyebrows-left-down') * .9 + mh.delta(e + 'eyebrows-right-down') * .9 + mh.delta(e + 'eye-left-slit') * .4 + mh.delta(e + 'eye-right-slit') * .4, 'sube': mh.delta(e + 'eyebrows-left-up') * .8 + mh.delta(e + 'eyebrows-right-up') * .8}
    shapes = {k: (d[:13380] @ hm.T) for k, d in shapes.items()}
    F = [i for i, q in enumerate(mh.FACES) if q.max() < 13380 and p[q, 1].min() > 1.452 and np.hypot(p[q, 0], p[q, 2]).max() < .17]
    neck = lambda q: p[q, 1].min() > 1.462 and np.abs(p[q, 0]).max() < .1 and p[q, 1].max() < 1.6 and np.hypot(p[q, 0], p[q, 2] + .02).min() > .035 and mh.UV[mh.FACE_UV[(mh.FACES == q).all(1).argmax()], 1].min() > .78
    isl = lambda q: (mh.UV[q, 0].min() > U0 - .004) & (mh.UV[q, 1].min() > W0 - .004) & (mh.UV[q, 1].max() < W1 + .004)
    F = [i for i in F if isl(mh.FACE_UV[i]) or (p[mh.FACES[i], 1].min() > 1.535 and np.hypot(p[mh.FACES[i], 0], p[mh.FACES[i], 2] - .06).max() < .06) or neck(mh.FACES[i])]
    fv, fu = mh.FACES[F], mh.FACE_UV[F]; uv = mh.UV; main = np.array([(uv[q, 0].min() > U0 - .004) & (uv[q, 1].min() > W0 - .004) & (uv[q, 1].max() < W1 + .004) for q in fu])
    nk = np.array([neck(q) for q in fv]) & ~main; mi = main | nk
    # Lo que no es piel de la cara es el interior de la boca y de los ojos: un tono oscuro fijo
    nrm = np.zeros_like(p)
    for a, b, c in ((0, 1, 2), (0, 2, 3)):
        al = mh.FACES[[q.max() < 13380 for q in mh.FACES]]; n = np.cross(p[al[:, b]] - p[al[:, a]], p[al[:, c]] - p[al[:, a]])
        for k in (a, b, c): np.add.at(nrm, al[:, k], n)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    N = lambda q: (q - [U0, W0]) / [U1 - U0, W1 - W0]
    key = np.stack([fv.ravel().astype(int), np.where(mi.repeat(4), fu.ravel().astype(int), -1), nk.repeat(4)], 1).astype(int); uq, inv = np.unique(key, axis=0, return_inverse=True); vi = uq[:, 0]; q = inv.reshape(-1, 4)
    real = uv[np.maximum(uq[:, 1], 0)]; nu = np.where((uq[:, 1] >= 0)[:, None], N(real), [.985, .01])
    kk = uq[:, 2] > 0; nu[kk] = np.c_[.004 + .1 * (.5 + p[vi][kk, 0] / .22), np.where(nrm[vi][kk, 2] > 0, .5, .47) + .028 * np.clip((p[vi][kk, 1] - 1.45) / .15, 0, 1)]
    nu = nu.astype(float); tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); tm = np.concatenate([mi, mi])
    P, hit = raster(nu, tri[tm], np.c_[p[vi], nrm[vi], real], TW, TH); hit0 = hit
    P = spread(P, hit, 8); X, Y, Z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(X); pos = P[..., :3]
    src = P[..., 6:8]
    c = sample(tex(f'skin_{skin}.jpg'), src)[..., :3] ** 2.2
    lum0 = c @ [.3, .59, .11]
    c = c * (np.array(tone) ** 1.25) * 1.02
    g_ = (c @ [.3, .59, .11])[..., None]; c = g_ + (c - g_) * .74
    J = lambda n: (mh.joint(v, n) @ hm.T) + M[mh.BONES.index('head')][:3, 3]
    eR, eL = J('eye.L____head'), J('eye.R____head'); mouth = p[mh.FACES[0]].mean(0) * 0 + J('oris05____head') if 'oris05____head' in mh.META['joints'] else np.array([0, 1.57, .09])
    lipsel = None
    # Cejas: tarjetas de pelo de MakeHuman pegadas a la textura
    b = mh.proxy(f'eyebrows_eyebrow{brow:03d}', v); bp = mh.skin(b['p'], b['w'], M); bt = tex(f'eyebrows_eyebrow{brow:03d}.png')
    bf, bu = [], []
    for a_, u_ in zip(b['faces'], b['fuv']):
        for k in range(1, len(a_) - 1): bf.append([a_[0], a_[k], a_[k + 1]]); bu.append([u_[0], u_[k], u_[k + 1]])
    bf, bu = np.array(bf), np.array(bu)
    k = 28; g_ = np.array([(i / k, j / k) for i in range(k + 1) for j in range(k + 1 - i)]); L = np.c_[g_, 1 - g_.sum(1)]
    bp3 = (bp[bf][:, None] * L[None, :, :, None]).sum(2).reshape(-1, 3); bu3 = (b['uv'][bu][:, None] * L[None, :, :, None]).sum(2).reshape(-1, 2)
    near = hit & (np.abs(Y - eR[1] - .012) < .032) & (ax < .075) & (Z > .02); d, i = cKDTree(bp3).query(pos[near]); br = sample(bt, bu3[i]); a = np.zeros((TH, TW)); a[near] = br[:, 3] * (d < .006); a = np.clip(gaussian_filter(a, 1.3) * 1.2, 0, 1)
    hairc = np.array([.022, .016, .012]) * (1 - grey) + np.array([.3, .29, .28]) * grey; c = c * (1 - a[..., None] * .9) + hairc * a[..., None] * .9
    # Barba de uno o dos dias y pelo corto bajo el casco
    n1, n2 = noise(pos, 1500, seed), noise(pos, 420, seed + 1); lipy = eR[1] - .072
    lipc = p[(np.abs(p[:, 0]) < .004) & (p[:, 1] < eR[1] - .05) & (p[:, 1] > eR[1] - .095)]; tipz = lipc[lipc[:, 2].argmax()] if len(lipc) else np.array([0, lipy, .1])
    red = (c[..., 0] - c[..., 1]) / np.maximum(c.sum(-1), 1e-3); lips = np.exp(-(X / .026) ** 4) * np.exp(-((Y - lipy) / .0125) ** 4) * (Z > .05)
    ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    if g > .5:
        jaw = 1 - ss(Y - (lipy + .012 + ss(ax, .03, .075) * .045), -.004, .012); must = np.exp(-(X / .034) ** 4) * np.exp(-((Y - lipy - .0165) / .0085) ** 2); area = np.maximum(jaw * ss(Z, -.03, .02) * ss(Y, 1.515, 1.545), must) * (1 - lips); st = area * beard * (.42 + .75 * ss(n1, .5, .75) * (.6 + .4 * n2)); st = gaussian_filter(st, .7); c = c * (1 - .72 * np.clip(st, 0, 1)[..., None]) + hairc * .72 * np.clip(st, 0, 1)[..., None]
    scalp = ss(Y - (eR[1] + .058 - ss(-Z, -.045, .03) * .062 - ss(-Z, .03, .08) * .05) + (n2 - .5) * .012, -.008, .014) * (1 - .0) * np.where((ax > .068) & (Z > -.03) & (Z < .02) & (Y < eR[1] + .012), 0, 1)
    if g > .5: scalp = np.maximum(scalp, np.exp(-((Z - .012) / .009) ** 2) * ss(Y, eR[1] - .03, eR[1] - .005) * (ax > .055))
    hn = .55 + .8 * noise(pos * [1, .35, 1], 700, seed + 4); dens = .97 if g < .5 else .92; sc = np.clip(scalp, 0, 1)[..., None] * dens; c = c * (1 - sc) + (hairc * hn[..., None] * 1.15) * sc
    # Sombra propia: cuencas, bajo la nariz, orejas y cuello; pestanas
    for E in (eR, eL): rr = np.sqrt(((X - E[0]) / .0175) ** 2 + ((Y - E[1]) / .0085) ** 2); lid = np.exp(-((rr - 1.0) / .17) ** 2) * (Z > .03) * ss(Y, E[1] - .006, E[1] + .002); c *= (1 - .55 * lid)[..., None]; c *= (1 - .22 * np.exp(-(rr / 1.7) ** 2) * (Z > .03))[..., None]
    c *= (1 - .3 * (1 - ss(Y, 1.5, 1.55)) * 1)[..., None]
    # Rubor, sol, polvo de concreto y sudor
    chk = np.exp(-(((ax - .043) / .02) ** 2 + ((Y - eR[1] + .035) / .02) ** 2)) + .8 * np.exp(-((X / .013) ** 2 + ((Y - eR[1] + .04) / .02) ** 2)) * (Z > .06); c *= 1 + chk[..., None] * np.array([.1, -.05, -.07])
    c *= (.95 + .1 * noise(pos, 55, seed + 7))[..., None]
    dust = np.clip((noise(pos, 42, seed + 2) - .42) * 1.8, 0, 1) * (.35 + .5 * np.clip(P[..., 4], 0, 1)) * .3 * (1 - lips) * (1 - .75 * sc[..., 0]); c = c * (1 - dust[..., None]) + np.array([.36, .32, .27]) * dust[..., None]
    c = spread(np.clip(c, 0, 1), hit0, 10); c[~hit0 & (c.sum(-1) == 0)] = np.array(tone) ** 2 * .3
    c[-16:, -24:] = [.075, .018, .014]  # interior de la boca
    # Relieve fino: poros y arrugas salen de la propia foto, sin la sombra ancha
    hgt = np.log(np.maximum(lum0, 1e-3)); hgt = hgt - gaussian_filter(hgt, 5); hgt = np.clip(gaussian_filter(hgt, .6), -.35, .35) * 1.6 + (n1 - .5) * .10 + (noise(pos, 480, seed + 9) - .5) * .14 + sc[..., 0] * (noise(pos * [1, .3, 1], 800, seed + 4) - .5) * .6 + a * .25
    dx, dy = np.gradient(hgt, axis=1) * hit0, np.gradient(hgt, axis=0) * hit0
    tz = np.exp(-(X / .02) ** 2) * (Z > .04) * .1 + chk * .04; rough = np.clip(.56 - tz + dust * .9 + sc[..., 0] * .25 - lips * .14 + (n2 - .5) * .1, .3, 1)
    nimg = np.stack([np.clip(.5 - dx * .8, 0, 1), np.clip(.5 + dy * .8, 0, 1), rough], -1)
    im = lambda x: Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8))
    im(c ** (1 / 2.2)).save(f'{OUT}/{name}_c.webp', quality=93, method=6); im(nimg).save(f'{OUT}/{name}_n.webp', quality=80, method=6)
    # Ojos
    ey = mh.proxy('eyes_low-poly', v); ep = mh.skin(ey['p'], ey['w'], M); ek = np.stack([np.concatenate(ey['faces']), np.concatenate(ey['fuv'])], 1); eu, ei = np.unique(ek, axis=0, return_inverse=True); qf, o = [], 0
    ei = ei.ravel()
    for a_ in ey['faces']:
        for k in range(1, len(a_) - 1): qf.append([ei[o], ei[o + k], ei[o + k + 1]])
        o += len(a_)
    w = mh.GAME_W[:13380][vi][:, [mh.BONES.index('head'), mh.BONES.index('chest')]]; w = w / np.maximum(w.sum(1, keepdims=True), 1e-6)
    prot = np.zeros(len(vi)); pp = p[vi]
    for E in (eR, eL): prot = np.maximum(prot, 1 - ss(np.hypot(pp[:, 0] - E[0], (pp[:, 1] - E[1]) * 1.4), .018, .03) * 1.0 * 1)
    prot = np.maximum(prot, 1 - ss(np.hypot(pp[:, 0] * .8, (pp[:, 1] - lipy) * 1.3), .024, .04)); prot *= pp[:, 2] > .02
    return dict(p=pp, n=nrm[vi], uv=nu, f=tri, head=w[:, 0], prot=prot, eyep=ep[eu[:, 0]], eyeuv=ey['uv'][eu[:, 1]], eyef=np.array(qf), eyetex=eye, **{'g_' + k: d[vi] for k, d in shapes.items()})


if __name__ == '__main__':
    names = sys.argv[2:] or list(WHO); from multiprocessing import Pool
    with Pool(4) as P: R = P.map(make, names)
    np.savez_compressed(OUT + '/cabezas.npz', **{f'{n}/{k}': x for n, r in zip(names, R) for k, x in r.items()})
    for n, r in zip(names, R): print(n, len(r['p']), len(r['f']), r['p'].min(0).round(3), r['p'].max(0).round(3), len(r['eyep']))
