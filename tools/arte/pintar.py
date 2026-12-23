"""Pinta el uniforme y el equipo sobre los mapas horneados: tejido, costuras, cinta reflejante, polvo y desgaste.

Uso: python pintar.py carpeta_horno salida_sin_extension
Color: el canal alfa dice cuanto se tine en el juego (1 = se tine con el color de la persona, 0.5 = color propio).
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
H, OUT = sys.argv[1:3]
P = np.load(H + '/pos.npy') - 2; P = np.stack([P[..., 0], P[..., 2], -P[..., 1]], -1)
NO = np.load(H + '/nobj.npy') * 2 - 1; NO = np.stack([NO[..., 0], NO[..., 2], -NO[..., 1]], -1)
T, AO, ID = np.load(H + '/normal.npy'), np.load(H + '/ao.npy'), np.load(H + '/pieza.npy')
from scipy.ndimage import distance_transform_edt
if 'civil' in sys.argv: a2 = np.load(H + '/ao2.npy'); AO = np.where(np.isin(ID, (1, 6, 13)), a2, AO)
near = distance_transform_edt(ID == 0, return_distances=False, return_indices=True); idf = ID[near[0], near[1]]
X, Y, Z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(X); up = NO[..., 1]
S = ID.shape; C = np.zeros(S + (3,), np.float32) + .3; TINT = np.zeros(S, np.float32); R = np.full(S, .85, np.float32); BUMP = np.zeros(S, np.float32)
G = [np.random.default_rng(i).random((32, 32, 32)).astype(np.float32) for i in range(6)]


def noise(f, k=0, q=P): return map_coordinates(G[k], (q.reshape(-1, 3) * f).T, order=1, mode='wrap').reshape(S)


def fbm(f, k=0): return noise(f, k) * .5 + noise(f * 2.1, k + 1) * .3 + noise(f * 4.3, k + 2) * .2


def ss(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def line(d, w): return 1 - ss(np.abs(d), w * .6, w)


ao = gaussian_filter(AO, .8); wide = fbm(9); mid = fbm(38, 1); fine = noise(420, 3); grain = noise(900, 4)
DUST = np.array([.40, .36, .30])
# Tejido antidesgarro, orientado con la prenda
ang = np.arctan2(X, Z)
weave = .5 + .5 * np.sin(Y * 2600) * np.sin((X + Z) * 2600); rip = np.maximum(line((Y * 1000) % 7 - 3.5, .55), line(((X * .8 + Z * .6) * 1000) % 7 - 3.5, .55))
stitch = lambda d, along: line(d, .0011) * (.35 + .65 * (np.sin(along * 1500) > -.1))


def put(k, col, tint, rough):
    m = idf == k; C[m] = np.broadcast_to(np.asarray(col, np.float32), S + (3,))[m] if np.ndim(col) < 3 else col[m]; TINT[m] = np.broadcast_to(tint, S)[m]; R[m] = np.broadcast_to(rough, S)[m]; return m


REFL, LIME = np.array([.62, .64, .65]), np.array([.62, .78, .05])
# 1 uniforme
arm = (ax > .19 + .0 * Y) & (Y > .84) & (Y < 1.36); leg = Y < .86
base = .80 + .10 * (wide - .5) + .10 * (mid - .5) + .05 * (weave - .5) - .05 * rip
fade = ss(NO[..., 1] * .5 + .5, .4, 1) * .05; base = base + fade
c = np.repeat(base[..., None], 3, -1).astype(np.float32); tint = np.ones(S, np.float32); r = np.full(S, .88, np.float32); b = rip * .12 + (weave - .5) * .10
side = np.where(leg, ax - .125, 9); seam = np.zeros(S); 
for d, al in ((np.where(leg & (NO[..., 0] * np.sign(X) > .9), Z - .004, 9), Y), (np.where(leg & (NO[..., 0] * np.sign(X) < -.9), Z + .004, 9), Y), (np.where(arm & (NO[..., 2] < -.92), ax - .245, 9), Y), (np.where(np.abs(Y - 1.36) < .1, ax - .172 - (1.36 - Y) * .1, 9), Y), (np.where(leg, Y - .108, 9), ang * .1), (np.where(arm, Y - .925, 9), ang * .05)):
    seam = np.maximum(seam, stitch(d - .003, al)); b -= line(d, .0016) * .5; c *= (1 - .25 * line(d, .0014))[..., None]
# Bolsa de carga en el muslo y refuerzos de codo y rodilla, marcados con costura doble
def panel(ca, cy, wa, hy, ang0, mask):
    u = (np.arctan2(np.sin(ang0 - ca), np.cos(ang0 - ca))) / wa; w = (Y - cy) / hy; k = np.maximum(np.abs(u), np.abs(w)); return np.where(mask, k, 9), u, w
lx = np.where(X > 0, .108, -.108); la = np.arctan2((X - lx) * np.sign(X), Z - .01)
k, u, w_ = panel(1.45, .71, .62, .085, la, leg); inn = (k < 1); b += np.where(inn, .0, 0); edge = line((k - 1) * .08, .0022); c *= (1 - .3 * edge)[..., None]; b += ss(1 - k, 0, .05) * inn * .9; fl = inn & (w_ > .42); b += ss(w_, .40, .44) * inn * .7; c *= (1 - .3 * inn * line((w_ - .42) * .085, .002))[..., None]; seam = np.maximum(seam, stitch((k - .93) * .08, Y + la * .1) * (k < 1.02))
kk = np.where(leg, np.maximum(np.abs(la) / 1.0, np.abs(Y - .5) / .13), 9); c *= np.where(kk < 1, .93, 1)[..., None]; seam = np.maximum(seam, stitch((kk - .96) * .12, Y + la * .1)); b += ss(1 - kk, 0, .02) * .3
c += (seam * .13)[..., None]
# Cinta reflejante en mangas y piernas
for cy, m in ((1.245, arm | ((ax > .17) & (Y > 1.2))), (.31, leg)):
    d = np.where(m, np.abs(Y - cy), 9); s = d < .0125; l = (d < .024) & ~s; hon = .9 + .1 * np.sin(Y * 3000) * np.sin((X + Z) * 3000)
    c[l] = LIME * (.75 + .2 * mid[l][:, None]); c[s] = (REFL * hon[..., None] * (.8 + .25 * mid[..., None]))[s]; tint[l | s] = 0; r[s] = .38; b += np.where(d < .024, .35, 0)
put(1, c, tint, r); BUMP[idf == 1] = b[idf == 1]
# 2 chaleco
base = .86 + .10 * (wide - .5) + .08 * (mid - .5) + .06 * (weave - .5); c = np.repeat(base[..., None], 3, -1); tint = np.ones(S); r = np.full(S, .8); b = (weave - .5) * .12
band = np.zeros(S, bool); sil = np.zeros(S, bool)
for cy in (1.035, 1.2): d = np.abs(Y - cy); band |= d < .025; sil |= d < .0155
d = np.abs(ax - .112); v = (Y > 1.2); band |= (d < .024) & v; sil |= (d < .0145) & v; pk = np.zeros(S, bool)
for cx, cy, hx, hy, sd in ((-.088, 1.1, .062, .066, 1), (.088, 1.1, .062, .066, 1), (.09, 1.32, .046, .058, 1), (-.092, 1.3, .036, .062, 1), (0, 1.13, .1, .075, -1)):
    o = (np.abs(X - cx) < hx + .004) & (np.abs(Y - cy) < hy + .008) & (Z * sd > 0); pk |= o; e = np.minimum(hx - np.abs(X - cx), hy - np.abs(Y - cy)); q = np.where(o, e, 9); c *= (1 - .0)[..., None] if False else 1; c += (stitch(q - .006, X + Y) * .10)[..., None]; c *= (1 - .22 * line(np.where(o, Y - cy - hy * .22, 9), .002))[..., None]
band &= ~pk & (ao > .35); sil &= ~pk & (ao > .35); l = band & ~sil; hon = .88 + .12 * np.sin((X + Y) * 2600) * np.sin((X - Y) * 2600)
c[l] = LIME * (.8 + .15 * mid[l][:, None]); c[sil] = (REFL * hon[..., None] * (.85 + .2 * mid[..., None]))[sil]; tint[band] = 0; r[sil] = .34
zp = (ax < .0045) & (Z > 0); c[zp] = .03; tint[zp] = 0; r[zp] = .45; b += np.where(zp, .5 * np.sin(Y * 2200), 0)
inner = np.zeros(S, bool); edge = line(Y - .988, .004); c[edge > .5] = .04; tint[edge > .5] = 0
put(2, c, tint, r); BUMP[idf == 2] = b[idf == 2]
nyl = (.8 + .3 * mid + .25 * (weave - .5))[..., None]
put(3, np.array([.035, .042, .05]) * nyl, 0, .95); BUMP[idf == 3] = ((weave - .5) * .3)[idf == 3]
bk = (np.abs(X) < .031) & (np.abs(Y - .982) < .027) & (Z > .05); c = np.array([.024, .025, .027]) * nyl; c[bk] = [.03, .03, .032]; put(4, c, 0, np.where(bk, .4, .8)); BUMP[idf == 4] = ((np.sin(Y * 1900) * .5) * .35)[idf == 4]
rub = Z > .075; c = np.array([.028, .029, .031]) * nyl; put(5, c, 0, np.where(rub, .55, .85)); BUMP[idf == 5] = ((weave - .5) * .3 * ~rub + (fine - .5) * .25 * rub)[idf == 5]
# 6 bota: cuero volteado, puntera lisa y suela de goma
yb, zb = Y, Z + .024; sole = yb < .031; lace = (yb > .088) & (np.abs(X - .118) < .024) & (zb > .035) & (NO[..., 2] > .2); c = np.array([.125, .083, .05]) * (.72 + .5 * mid + .25 * (fine - .5))[..., None]; toe = (zb > .115) & ~sole; c[toe] *= .62; c[(np.abs(yb - .108) < .0016) | (np.abs(zb - .112) < .0014)] *= 1.6; c[sole] = np.array([.022, .021, .02]) * (.8 + .4 * mid[sole][:, None])
ln = np.zeros(S)
for ly in (.1, .115, .13, .145): ln = np.maximum(ln, line(Y - ly - .002 - .27 * np.abs(X - .118) * 0, .006))
c[lace & (ln > .5)] = np.array([.09, .075, .05]); put(6, c, 0, np.where(sole, .8, np.where(toe, .55, .72))); BUMP[idf == 6] = ((fine - .5) * .5 + (mid - .5) * .4)[idf == 6]
# 7 guante: dorso de tela, palma de cuero, nudillos de goma
palm = NO[..., 0] < -.15; th = -(Y - .9) * .966; kn = (np.abs(th - .083) < .014) & (NO[..., 0] > .2); cf = Y > .905; c = np.array([.055, .06, .062]) * (.8 + .4 * mid + .3 * (weave - .5))[..., None]; c[palm] = (np.array([.24, .17, .10]) * (.7 + .5 * mid + .2 * (fine - .5))[..., None])[palm]; c[kn] = .02; c[cf] = [.02, .02, .022]
put(7, c, 0, np.where(palm, .7, np.where(kn, .5, .88))); BUMP[idf == 7] = ((weave - .5) * .3 * ~palm + (fine - .5) * .5 * palm)[idf == 7]
# 8 casco: plastico con rayones, calcomanias y mugre
rng = np.random.default_rng(4); scr = np.zeros(S)
for i in range(46):
    q = rng.normal(size=3); q /= np.linalg.norm(q); o = rng.uniform(-.09, .09); a = rng.normal(size=3); a -= q * a.dot(q); a /= np.linalg.norm(a); rel = P - np.array([0, 1.66, -.015]); along = rel @ a; c0 = rng.uniform(-.1, .1); scr = np.maximum(scr, line(rel @ q - o + .002 * np.sin(along * 60 + i), .0007) * (np.abs(along - c0) < rng.uniform(.004, .018)))
c = np.repeat((.93 - .10 * (wide - .5) - .05 * (mid - .5) - .10 * scr)[..., None], 3, -1); tint = np.ones(S)
st = (NO[..., 0] * np.sign(X) > .55) & (np.abs(Z + .02) < .042) & (np.abs(Y - 1.672) < .011); c[st] = REFL * .95; tint[st] = 0; bs = (Z < -.09) & (np.abs(Y - 1.665) < .013) & (ax < .05); c[bs] = REFL * .95; tint[bs] = 0
put(8, c, tint, .34 + .25 * mid + .3 * scr); BUMP[idf == 8] = (-scr * .15 + (fine - .5) * .06)[idf == 8]
lens = (NO[..., 2] > .55) & (np.hypot(X, (Y - 1.746)) < .0145) & (Z > .08); c = np.array([.025, .026, .028]) * nyl; c[lens] = [.75, .78, .8]; put(9, c, 0, np.where(lens, .12, .6))
gl = (np.abs(X) < .05) & (np.abs(Y - 1.711) < .0155) & (Z > .06) & (NO[..., 2] > .1); c = np.array([.02, .021, .022]) * nyl; c[gl] = np.array([.05, .038, .018]); put(10, c, 0, np.where(gl, .07, .7))
put(11, np.array([.03, .031, .034]) * nyl, 0, .8); BUMP[idf == 11] = (np.sin((Y + Z) * 2600) * .15)[idf == 11]
scrn = (np.abs(X + .092) < .016) & (np.abs(Y - 1.365) < .009); grl = (np.abs(X + .092) < .017) & (np.abs(Y - 1.335) < .012); c = np.array([.02, .021, .023]) * nyl; c[scrn] = [.18, .24, .16]; c[grl & (np.sin(Y * 2500) > 0)] = .006; yl = (np.abs(Y - 1.386) < .003) & (X < -.06); c[yl] = [.6, .42, .02]; put(12, c, 0, np.where(scrn, .15, .5))
sk_ = np.array([.42, .24, .16]) * (.85 + .2 * mid + .12 * (fine - .5))[..., None]; put(13, sk_, 0, .55); BUMP[idf == 13] = ((fine - .5) * .25)[idf == 13]
CIVIL = 'civil' in sys.argv
if CIVIL:  # misma tela, otra prenda: camisa a cuadros y pantalon de mezclilla, sin cintas ni bolsas de equipo
    m = idf == 1; bas = (.80 + .12 * (wide - .5) + .12 * (mid - .5))[..., None]; hh_ = np.where(arm, Z * 1.0, X); g1, g2 = (Y * 1000) % 74 < 26, (hh_ * 1000) % 74 < 26
    sh = np.array([.30, .32, .33]) * bas; sh = np.where(g1[..., None], sh * [.45, .5, .62], sh); sh = np.where(g2[..., None], sh * [.55, .58, .7], sh); fin_ = (((Y * 1000 + 24) % 74) < 3) | (((hh_ * 1000 + 24) % 74) < 3); sh = np.where(fin_[..., None], [.5, .12, .08], sh)
    tw = .5 + .5 * np.sin((X + Y + Z) * 4200); jean = np.array([.075, .115, .19]) * (.75 + .5 * mid + .25 * (tw - .5) + .25 * ss(Z, .02, .1) * (Y > .3))[..., None]
    jean += (seam * np.array([.25, .15, .05])[:, None, None]).transpose(1, 2, 0) * .6
    low_ = Y < .985; cc_ = np.where(low_[..., None], jean, sh); bt = (ax < .007) & (Z > 0) & ~low_ & (((Y * 1000) % 85) < 11); cc_[bt] = [.6, .58, .5]; pl = line(ax - .017, .001) * (Z > 0) * ~low_; cc_ *= (1 - .3 * pl)[..., None]; C[m] = cc_[m]; TINT[m] = 0; R[m] = .9
# Sombra propia, desgaste de bordes y polvo de concreto
blur = gaussian_filter(np.where(ID > 0, ao, ao.mean()), 6); shade = np.clip(ao / .95, 0, 1) ** 1.15
C *= (.42 + .58 * shade)[..., None]
low = 1 - ss(Y, .05, .55); knee = np.exp(-(((Y - .47) / .1) ** 2)) * ss(Z, .02, .07) * (Y < .8); elbow = np.exp(-(((Y - 1.14) / .07) ** 2)) * ss(-Z, .03, .07) * (ax > .2); seat = np.exp(-(((Y - .88) / .07) ** 2)) * ss(-Z, .06, .12) * (ax < .19)
patch = ss(fbm(16, 2), .36, .66); spl = ss(noise(170, 5), .74, .86)
d = .05 + .09 * np.clip(up, 0, 1) + .26 * low + .4 * knee + .26 * elbow + .18 * seat; d = d * (.3 + .9 * patch) * (.75 + .4 * fine) + .14 * spl * (.15 + low + knee); d += (1 - shade) * .10; sk = np.isin(idf, (10,)); d = np.where(sk, d * .35, d); d = np.where(idf == 8, d * .75, d); d = np.where(idf == 6, d * 1.2 + .04, d); d = np.where(idf == 2, d * .8, d); d = np.where(idf == 7, d + .15 * patch, d); d = np.where(idf == 13, d * .6 + .12 * patch, d); d = d * (1.7 if CIVIL else 1) + (.12 if CIVIL else 0); d = np.clip(d, 0, .72)
C = C * (1 - d[..., None]) + DUST * (.85 + .3 * mid[..., None]) * d[..., None]; TINT *= 1 - d * .95; R = np.clip(R + d * .5, .05, 1)
greasy = ss(fbm(21, 3), .62, .74) * (idf < 3) * .16; C *= (1 - greasy)[..., None]
# Normal final: la horneada mas el detalle pintado
n = T * 2 - 1; hh = gaussian_filter(BUMP, .5); gx, gy = np.gradient(hh, axis=1), np.gradient(hh, axis=0); same = (np.roll(idf, 1, 0) == idf) & (np.roll(idf, 1, 1) == idf) & (np.roll(idf, -1, 0) == idf) & (np.roll(idf, -1, 1) == idf); n[..., 0] -= gx * .55 * same; n[..., 1] += gy * .55 * same
bad = np.abs(n[..., 2]) < .05; n[bad] = [0, 0, 1]; n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
def fill(a): return a[near[0], near[1]]
far = ID == 0
im = lambda x, m: Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8), m)
if CIVIL: C *= .92
col = np.concatenate([np.clip(C, 0, 1) ** (1 / 2.2), (.5 + .5 * np.clip(TINT, 0, 1))[..., None]], -1); im(col, 'RGBA').resize((1024, 1024) if CIVIL else S, Image.LANCZOS).save(OUT + '_c.webp', quality=84, alpha_quality=80, method=6, exact=True)
if not CIVIL: im(np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, R], -1), 'RGB').save(OUT + '_n.webp', quality=84, method=6)
