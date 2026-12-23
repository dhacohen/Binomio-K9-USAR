"""Materiales del juego: color, normal, rugosidad y sombra propia, en mosaico sin costuras.

Cada superficie se construye en relieve (piedras cortadas por planos, grietas, poros) y de ese relieve
salen las normales y la oclusion, como en un material escaneado.
Uso: python materiales.py salida [nombre ...]
"""
import sys, os
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from PIL import Image

N = 1024
yy, xx = np.mgrid[0:N, 0:N] / N


def rng(s): return np.random.default_rng(s)


def noise(seed, beta=2.0, lo=1, hi=None, aniso=(1, 1)):
    """Ruido fractal periodico con espectro 1/f^beta, entre lo y hi ciclos por mosaico; 0..1 aprox."""
    r = rng(seed)
    fx = np.fft.fftfreq(N) * N * aniso[0]
    fy = np.fft.fftfreq(N) * N * aniso[1]
    f = np.hypot(*np.meshgrid(fx, fy))
    a = np.where((f >= lo) & (f <= (hi or N)), 1 / np.maximum(f, 1e-6) ** (beta / 2), 0)
    n = np.fft.ifft2(np.fft.fft2(r.standard_normal((N, N))) * a).real
    n = (n - n.mean()) / n.std()
    return np.clip(0.5 + n / 6, 0, 1)


def st(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def warp(f, seed, amp, lo=2, hi=40):
    u = (noise(seed, 2.2, lo, hi) - 0.5) * amp * N
    v = (noise(seed + 1, 2.2, lo, hi) - 0.5) * amp * N
    return nd.map_coordinates(f, [yy * N + v, xx * N + u], order=1, mode='wrap')


def cells(n, seed):
    """Distancia a la primera y segunda semilla, e indice."""
    r = rng(seed)
    p = r.random((n, 2))
    q = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    d, k = cKDTree(q).query(np.stack([xx.ravel(), yy.ravel()], 1), k=2)
    s = np.sqrt(n)
    return d[:, 0].reshape(N, N) * s, d[:, 1].reshape(N, N) * s, (k[:, 0] % n).reshape(N, N)


def cracks(seed, count, length, wander=0.35, width=1.2, branch=0.3):
    """Grietas quebradas que siguen un rumbo y a veces se bifurcan; 1 = centro de la grieta."""
    r = rng(seed)
    m = np.zeros((N, N), np.float32)
    todo = [(r.random() * N, r.random() * N, r.random() * 6.283, length, 1.0, 0) for _ in range(count)]
    while todo:
        x, y, a0, L, w, lv = todo.pop()
        dev, turn = 0.0, 0
        for i in range(int(L * 2)):
            if turn <= 0: dev = r.normal() * wander * 1.6; turn = r.integers(5, 26)
            turn -= 1
            a = a0 + dev
            x += np.cos(a) / 2; y += np.sin(a) / 2
            v = w * (1 - i / (L * 2)) ** 0.6 * (0.55 + 0.45 * r.random())
            iy, ix = int(y) % N, int(x) % N
            if v > m[iy, ix]: m[iy, ix] = v
            if lv < 2 and r.random() < branch / 260: todo.append((x, y, a0 + r.choice([-1, 1]) * r.uniform(0.6, 1.3), L * r.uniform(0.15, 0.4), w * 0.6, lv + 1))
    g = nd.gaussian_filter(m, width * 0.7, mode='wrap')
    return np.clip(g * width * 1.9, 0, 1)


class Bed:
    """Lecho donde se van dejando piedras y trozos, cada uno cortado por planos al azar."""

    def __init__(self, h, col):
        self.h = h.copy(); self.col = col.copy(); self.id = np.zeros((N, N), np.int32); self.k = 0
        self.fine = noise(901, 2.0, 12)

    def drop(self, seed, count, size, colors, flat=0.5, sink=0.35, facets=7, rough=0.06, power=2.2, where=None):
        r = rng(seed)
        colors = np.array(colors, float)
        for _ in range(count):
            s = size[0] + (size[1] - size[0]) * r.random() ** power  # radio en pixeles
            cx, cy = r.random() * N, r.random() * N
            if where is not None and r.random() > where[int(cy), int(cx)]: continue
            R = int(s * 1.5) + 2
            X, Y = np.meshgrid(np.arange(-R, R + 1), np.arange(-R, R + 1))
            ox, oy = int(cx), int(cy)
            u = (X + ox - cx) / s; v = (Y + oy - cy) / s
            a0 = r.random() * 6.283; c, d = np.cos(a0), np.sin(a0); e = r.uniform(0.62, 1.0)
            u, v = c * u + d * v, (-d * u + c * v) / e
            f = r.normal(size=(R * 2 + 1, R * 2 + 1)) * 0
            top = np.full_like(u, flat * r.uniform(0.7, 1.2)) + u * r.normal() * 0.12 + v * r.normal() * 0.12
            for _k in range(facets):
                b = r.random() * 6.283; sl = r.uniform(0.55, 3.2); o = r.uniform(0.62, 1.0)
                top = np.minimum(top, (o - (u * np.cos(b) + v * np.sin(b))) * sl)
            iy = (Y + oy) % N; ix = (X + ox) % N
            nn = self.fine[(iy + int(r.integers(N))) % N, (ix + int(r.integers(N))) % N]
            top = top + (nn - 0.5) * rough * 4
            base = np.median(self.h[iy, ix])
            z = base + (top - sink * flat) * s
            on = (top > 0.02) & (z > self.h[iy, ix])
            self.k += 1
            tone = colors[r.integers(len(colors))] * r.uniform(0.82, 1.16) * (1 + r.normal() * 0.016 * np.array([1, 0, -1]))
            self.h[iy[on], ix[on]] = z[on]
            self.id[iy[on], ix[on]] = self.k
            self.col[iy[on], ix[on]] = tone * (0.84 + 0.32 * nn[on])[:, None]


def ambient(h, scale=1.0):
    """Oclusion a varias escalas a partir del relieve."""
    o = np.zeros_like(h)
    for s, w in ((2, 0.9), (5, 1.0), (12, 1.0), (28, 0.7)):
        o += w * np.clip((nd.gaussian_filter(h, s, mode='wrap') - h) / s, 0, 2) * scale
    return np.exp(-o * 0.95)


def save(out, name, col, h, rough, strength=1.0, ao_in_color=0.55, ao_scale=1.0):
    """h en pixeles. *_c: color sRGB con parte de la sombra propia. *_n: normal x, normal y, rugosidad."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    il = 1 / np.sqrt(gx * gx + gy * gy + 1)
    ao = ambient(h, ao_scale)
    c = np.clip(col * (1 - ao_in_color + ao_in_color * ao)[..., None], 0, 1)
    n = np.stack([-gx * il * 0.5 + 0.5, gy * il * 0.5 + 0.5, np.clip(rough * (0.9 + 0.1 * ao), 0, 1)], -1)
    os.makedirs(out, exist_ok=True)
    Image.fromarray((c * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}_c.webp', quality=78, method=6)
    Image.fromarray((n * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}_n.webp', quality=80, method=6)
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    print(name, 'media lineal', lin.mean((0, 1)).round(3), 'ao', ao.mean().round(2), os.path.getsize(f'{out}/{name}_c.webp') // 1024, os.path.getsize(f'{out}/{name}_n.webp') // 1024, 'KB')


def rgb(*v): return np.array(v, float) / 255
def mixc(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
def flatc(c): return np.ones((N, N, 3)) * c


# ---------- superficies ----------
def calle(out):
    """Calle bajo un colapso: asfalto viejo casi tapado por polvo de concreto y esquirlas. 3 m por lado."""
    big, mid, fine = noise(1, 2.6, 1, 60), noise(2, 2.4, 4, 300), noise(3, 1.5, 40)
    d1, _, k = cells(16000, 4)
    ag = rng(5).random(16000)[k]
    asf = mixc(flatc(rgb(108, 106, 102)), rgb(140, 136, 130), st(0.55, 1.0, ag) * st(0.6, 0.2, d1)) * (0.82 + 0.36 * fine)[..., None]
    h = -d1 * 1.1 + fine * 1.5 + big * 10
    ck = cracks(6, 5, 620, 0.35, 1.3, 1.2)
    h -= ck * 7
    asf *= (1 - 0.65 * ck)[..., None]
    dust = st(0.24, 0.66, nd.gaussian_filter(big * 0.4 + noise(7, 2.3, 4, 200) * 0.6, 1.2, mode='wrap'))
    dc = mixc(flatc(rgb(166, 158, 146)), rgb(192, 185, 173), mid) * (0.88 + 0.24 * fine)[..., None]
    col = mixc(asf, dc, dust * (1 - ck * 0.7) * 0.93)
    h += dust * (4 + mid * 6)
    b = Bed(h, col)
    conc = [rgb(176, 171, 162), rgb(160, 156, 149), rgb(190, 184, 173), rgb(142, 139, 134)]
    w = 0.12 + 0.88 * st(0.42, 0.62, big)
    b.drop(11, 9000, (1.2, 4), conc + [rgb(120, 116, 110)], 0.6, 0.3, 5, where=w)
    b.drop(12, 1500, (4, 13), conc + [rgb(150, 92, 70)], 0.55, 0.35, 7, 0.05, 2.6, w)
    b.drop(13, 90, (13, 34), conc, 0.4, 0.45, 8, 0.03, 2.0, w)
    save(out, 'calle', b.col, b.h, 0.86 + 0.1 * dust, 0.8, 0.45, 0.8)


def tierra(out):
    """Ladera seca: tierra suelta, terrones, piedrin y restos de pasto. 3 m por lado."""
    big, mid, fine = noise(21, 2.6, 1, 60), noise(22, 1.8, 4, 300), noise(23, 1.4, 40)
    col = mixc(flatc(rgb(126, 98, 70)), rgb(164, 134, 99), big * 0.5 + mid * 0.5) * (0.78 + 0.44 * fine)[..., None]
    h = big * 22 + mid * 14 + fine * 2.4
    ck = cracks(26, 10, 300, 0.5, 1.2, 1.5) * st(0.55, 0.35, big)
    h -= ck * 6; col *= (1 - 0.5 * ck)[..., None]
    b = Bed(h, col)
    soil = [rgb(150, 120, 88), rgb(132, 104, 76), rgb(168, 140, 106)]
    b.drop(31, 9000, (1.2, 4.5), soil, 0.7, 0.3, 5)
    b.drop(32, 900, (4, 12), soil + [rgb(150, 138, 122), rgb(118, 106, 94)], 0.6, 0.35, 7, 0.06, 2.6)
    b.drop(33, 46, (12, 30), [rgb(152, 142, 126), rgb(132, 120, 106)], 0.45, 0.5, 8, 0.04)
    # Paja seca suelta
    r = rng(34); g = b.col; hh = b.h
    for _ in range(1500):
        x, y, a, L = r.random() * N, r.random() * N, r.random() * 6.283, r.uniform(10, 55)
        if big[int(y), int(x)] < 0.45 and r.random() < 0.7: continue
        c = rgb(196, 170, 118) * r.uniform(0.7, 1.12); cur = r.normal() * 0.025
        for i in range(int(L * 1.5)):
            a += cur / 1.5; x += np.cos(a) / 1.5; y += np.sin(a) / 1.5
            iy, ix = int(y) % N, int(x) % N
            g[iy, ix] = c; hh[iy, ix] = max(hh[iy, ix], hh[iy, ix] + 1.0)
    save(out, 'tierra', g, hh, 0.93 + 0 * big, 0.8)


def grava(out):
    """Patio de practica: grava triturada compactada. 2.4 m por lado."""
    big, mid, fine = noise(41, 2.6, 1, 60), noise(42, 1.9, 4, 300), noise(43, 1.4, 40)
    col = mixc(flatc(rgb(136, 124, 106)), rgb(164, 153, 134), mid) * (0.8 + 0.4 * fine)[..., None]
    b = Bed(big * 14 + mid * 6 + fine * 2, col)
    t = [rgb(150, 145, 136), rgb(128, 124, 118), rgb(170, 163, 150), rgb(110, 106, 102), rgb(158, 142, 122)]
    b.drop(51, 14000, (1.3, 4), t, 0.7, 0.3, 5)
    b.drop(52, 6500, (4, 11), t, 0.62, 0.32, 7, 0.05, 1.8, 0.35 + 0.65 * st(0.35, 0.6, big))
    save(out, 'grava', b.col, b.h, 0.9 + 0 * big, 0.85)


def nieve(out):
    """Nieve pisada con piedra que asoma. 5 m por lado."""
    big, mid, fine = noise(61, 2.9, 1, 40), noise(62, 2.0, 5, 200), noise(63, 1.6, 30)
    col = mixc(flatc(rgb(214, 221, 231)), rgb(238, 241, 245), st(0.3, 0.7, big * 0.6 + mid * 0.4)) * (0.965 + 0.05 * fine)[..., None]
    h = big * 46 + mid * 16 + fine * 1.6
    r = rng(64)
    for _ in range(34):  # huellas
        x, y, a = r.random() * N, r.random() * N, r.random() * 6.283
        for s in (-1, 1):
            u = ((xx * N - x - np.cos(a + 1.57) * s * 14 - np.cos(a) * s * 32 + N / 2) % N) - N / 2
            v = ((yy * N - y - np.sin(a + 1.57) * s * 14 - np.sin(a) * s * 32 + N / 2) % N) - N / 2
            p, q = u * np.cos(a) + v * np.sin(a), -u * np.sin(a) + v * np.cos(a)
            d = np.sqrt((p / 30) ** 2 + (q / 11.5) ** 2)
            h += -7 * st(1.15, 0.7, d) + 2 * np.exp(-((d - 1.18) / 0.13) ** 2)
    b = Bed(h, col)
    t = [rgb(108, 108, 110), rgb(86, 87, 90), rgb(128, 124, 118)]
    w = st(0.62, 0.78, noise(65, 2.4, 1, 24))
    b.drop(66, 500, (2, 8), t, 0.7, 0.4, 6, 0.06, 2.0, 0.03 + w)
    b.drop(67, 60, (9, 26), t, 0.6, 0.5, 8, 0.05, 2.0, w)
    save(out, 'nieve', b.col, b.h, np.where(b.id > 0, 0.9, 0.62 + 0.14 * mid), 0.5, 0.16)


def concreto(out):
    """Cara colada y gastada de una losa: tablas del encofrado, burbujas, manchas de agua, polvo. 2.4 m por lado."""
    big, mid, fine = noise(71, 2.6, 1, 50), noise(72, 2.3, 4, 300), noise(73, 1.4, 40)
    col = mixc(flatc(rgb(158, 154, 147)), rgb(192, 188, 179), st(0.25, 0.75, big * 0.55 + mid * 0.45)) * (0.92 + 0.16 * fine)[..., None]
    h = mid * 5 + fine * 1.5 + big * 6
    # Juntas y tono de cada tabla
    nb = 6; b = (yy + (noise(74, 2, 1, 3) - 0.5) * 0.006) * nb; k = np.floor(b).astype(int) % nb; f = b % 1
    r = rng(75); j = np.minimum(f, 1 - f) / nb * N
    h += r.normal(size=nb)[k] * 1.1 + 2.2 * np.exp(-(j / 1.6) ** 2)
    col *= (1 + r.normal(size=nb)[k] * 0.035 - 0.10 * np.exp(-(j / 2.2) ** 2))[..., None]
    veta = noise(76, 1.4, 3, 500, (1, 0.05))
    col *= (0.95 + 0.1 * veta)[..., None]; h += veta * 1.1
    # Burbujas de aire
    d1, _, q = cells(2600, 77); sz = rng(78).random(2600)[q]
    pit = st(0.34, 0.2, d1 / (0.22 + 0.62 * sz ** 14)) * (sz > 0.62)
    h -= pit * (2 + 7 * sz ** 3); col *= (1 - 0.38 * pit)[..., None]
    # Escurrimientos, oxido y desconche con agregado a la vista
    esc = st(0.55, 0.8, noise(79, 2.0, 2, 200, (1, 0.09)))
    col = mixc(col, rgb(112, 108, 102), esc * 0.5)
    ox = st(0.74, 0.9, noise(80, 2.2, 2, 120, (1, 0.22)))
    col = mixc(col, rgb(140, 96, 64), ox * 0.45)
    c1, c2, _ = cells(420, 87)
    sp = st(0.70, 0.715, noise(81, 2.3, 2, 30) + (noise(82, 1.8, 12, 160) - 0.5) * 0.16 + (0.5 - c1) * 0.05)
    d2, _, q2 = cells(9000, 83); tn = rng(84).random(9000)[q2]
    agg = mixc(flatc(rgb(170, 163, 150)), rgb(134, 129, 123), tn) * (0.86 + 0.3 * fine)[..., None]
    col = mixc(col, agg, sp); h += sp * (-9 + 4 * st(0.7, 0.1, d2))
    ck = cracks(85, 3, 620, 0.3, 0.9, 0.7)
    h -= ck * 6; col *= (1 - 0.55 * ck)[..., None]
    dust = st(0.5, 0.75, noise(86, 2.4, 1, 80))
    col = mixc(col, rgb(190, 182, 168), dust * 0.32)
    save(out, 'concreto', col, h, 0.84 + 0.1 * dust - 0.06 * esc, 0.55, 0.45, 0.7)


def fractura(out):
    """Concreto partido: pasta aspera con piedrin a la vista. 0.9 m por lado."""
    big, mid, fine = noise(91, 2.4, 2, 60), noise(92, 2.2, 5, 300), noise(93, 1.9, 24)
    col = mixc(flatc(rgb(176, 171, 162)), rgb(204, 199, 189), mid) * (0.84 + 0.32 * fine)[..., None]
    h = big * 70 + mid * 14 + fine * 2.4
    b = Bed(h, col)
    t = [rgb(146, 141, 134), rgb(126, 122, 119), rgb(162, 148, 130), rgb(178, 169, 156), rgb(140, 130, 119)]
    b.drop(94, 420, (6, 19), t, 0.55, 0.62, 9, 0.03, 1.4)
    b.drop(95, 2600, (1.4, 4.2), t + [rgb(196, 190, 180)], 0.7, 0.4, 5)
    # Huecos que dejo el piedrin arrancado
    d1, _, q = cells(210, 96); sz = rng(97).random(210)[q]
    ho = st(0.3, 0.12, d1) * (sz > 0.62)
    b.h -= ho * 12; b.col *= (1 - 0.18 * ho)[..., None]
    save(out, 'fractura', b.col, b.h, 0.94 + 0 * big, 0.6, 0.4, 0.45)


def adobe(out):
    """Muro de adobe con repello caido. 2.4 m por lado."""
    big, mid, fine = noise(101, 2.5, 1, 40), noise(102, 2.2, 4, 300), noise(103, 1.5, 40)
    rows, cols = 14, 6
    ry = yy * rows + (warp(mid, 104, 0.02) - 0.5) * 0.35; row = np.floor(ry).astype(int); fy = ry - row
    rx = xx * cols + (row % 2) * 0.5 + (mid - 0.5) * 0.12; cl = np.floor(rx).astype(int); fx = rx - cl
    e = np.minimum(np.minimum(fy, 1 - fy) / rows, np.minimum(fx, 1 - fx) / cols) * N
    m = st(2.5, 7.5, e)
    t = rng(105).random((rows, cols))[row % rows, cl % cols]
    col = mixc(flatc(rgb(132, 94, 64)), rgb(170, 130, 92), t * 0.6 + mid * 0.4) * (0.82 + 0.36 * fine)[..., None]
    col = mixc(col, rgb(148, 120, 90), (1 - m) * 0.8)
    h = m * 11 + mid * 9 + fine * 2.2 + t * 2.5
    r = rng(106)
    for _ in range(1300):
        x, y, a = r.random() * N, r.random() * N, r.random() * 6.283; c = rgb(196, 166, 112) * r.uniform(0.7, 1.1)
        for i in range(int(r.uniform(5, 22))):
            x += np.cos(a); y += np.sin(a); col[int(y) % N, int(x) % N] = c
    pl = st(0.545, 0.565, warp(big, 107, 0.05))
    pc = mixc(flatc(rgb(196, 182, 156)), rgb(214, 204, 184), noise(108, 2, 2, 200)) * (0.94 + 0.12 * fine)[..., None]
    pc = mixc(pc, rgb(150, 122, 92), st(0.55, 0.8, noise(109, 2, 2, 120, (1, 0.12))) * 0.5)
    ck = cracks(110, 8, 340, 0.4, 0.9, 1.2)
    col = mixc(col, pc * (1 - 0.5 * ck)[..., None], pl); h = h * (1 - pl) + pl * (26 + mid * 4 + fine - ck * 5)
    save(out, 'adobe', col, h, 0.95 + 0 * big, 0.6, 0.45, 0.7)


def roca(out):
    """Granito de ladera, con fracturas y liquen. 2.4 m por lado."""
    big, mid, fine = noise(121, 2.4, 1, 60), noise(122, 2.1, 4, 400), noise(123, 1.3, 50)
    d1, _, q = cells(26000, 124); t = rng(125).random(26000)[q]
    col = mixc(flatc(rgb(136, 134, 131)), rgb(176, 173, 167), big * 0.5 + mid * 0.5)
    col = np.where((t > 0.8)[..., None], col * 1.22, np.where((t < 0.16)[..., None], col * 0.62, col)) * (0.9 + 0.2 * fine)[..., None]
    a, b2, _ = cells(26, 126); a = warp(b2 - a, 127, 0.07)
    fr = st(0.05, 0.0, a)
    h = big * 60 + mid * 24 + fine * 2.4 - fr * 14 - cracks(128, 6, 420, 0.4, 1.0, 1.0) * 6
    col *= (1 - 0.4 * fr)[..., None]
    lq = st(0.62, 0.72, warp(noise(129, 2.0, 5, 90), 130, 0.03))
    col = mixc(col, mixc(flatc(rgb(122, 124, 92)), rgb(164, 162, 132), mid), lq * 0.6)
    save(out, 'roca', col, h, 0.88 + 0 * big, 0.6, 0.45, 0.5)


def escombro(out):
    """Monton de escombro: trozos de concreto, ladrillo y polvo, muy junto. 2 m por lado."""
    big, mid, fine = noise(141, 2.6, 1, 50), noise(142, 2.3, 4, 300), noise(143, 1.5, 40)
    col = mixc(flatc(rgb(164, 156, 144)), rgb(190, 183, 171), mid) * (0.86 + 0.28 * fine)[..., None]
    b = Bed(big * 40 + mid * 16 + fine * 2, col)
    conc = [rgb(178, 173, 164), rgb(162, 158, 151), rgb(192, 186, 175), rgb(146, 143, 138), rgb(172, 164, 152)]
    b.drop(151, 260, (34, 92), conc, 0.42, 0.3, 8, 0.02, 1.6)
    b.drop(152, 1300, (12, 34), conc * 3 + [rgb(152, 96, 74), rgb(128, 124, 120)], 0.5, 0.3, 8, 0.03, 1.8)
    b.drop(153, 6500, (3, 12), conc * 2 + [rgb(158, 100, 78), rgb(134, 130, 124)], 0.55, 0.32, 7, 0.05, 2.2)
    b.drop(154, 9000, (1.3, 4), conc, 0.6, 0.3, 5)
    d = st(0.45, 0.7, noise(155, 2.4, 1, 60))
    c = mixc(b.col, rgb(184, 176, 163), d * 0.4)
    save(out, 'escombro', c, b.h, 0.93 + 0 * big, 0.7, 0.6, 0.6)


def madera(out):
    """Tablas viejas sin pintar, con veta, nudos, rajaduras y clavos. 1.6 m por lado; la veta corre en horizontal."""
    big, mid, fine = noise(161, 2.4, 1, 40), noise(162, 2.0, 4, 300), noise(163, 1.4, 40)
    nb = 9; b = yy * nb; k = np.floor(b).astype(int) % nb; f = b % 1
    r = rng(164); j = np.minimum(f, 1 - f) / nb * N
    sh = r.random(nb)[k]
    u = (xx + sh) % 1
    gr = nd.map_coordinates(noise(165, 1.7, 3, 500, (1, 0.035)), [yy * N, ((u * N) % N)], order=1, mode='wrap')
    wav = nd.map_coordinates(noise(166, 2.4, 2, 60, (1, 0.12)), [yy * N, ((u * N) % N)], order=1, mode='wrap')
    ring = 0.5 + 0.5 * np.sin((wav * 9 + f * 5 + sh * 20) * 6.283)
    col = mixc(flatc(rgb(112, 92, 72)), rgb(166, 144, 118), gr * 0.6 + ring * 0.25 + sh * 0.25)
    col = mixc(col, rgb(142, 136, 126), st(0.35, 0.75, big * 0.5 + sh * 0.5) * 0.65)
    h = gr * 5 + ring * 1.6 + r.normal(size=nb)[k] * 1.8
    for i in range(26):  # nudos
        x, y, s = r.random(), (r.integers(nb) + r.uniform(0.25, 0.75)) / nb, r.uniform(0.006, 0.014)
        d = np.hypot(((xx - x + 0.5) % 1 - 0.5) / 1.7, (yy - y + 0.5) % 1 - 0.5) / s
        col = mixc(col, rgb(70, 50, 36), st(1.25, 0.6, d) * 0.85); h += -2.5 * st(1.2, 0.9, d) + 1.5 * st(0.8, 0.3, d)
    raja = st(0.80, 0.88, noise(167, 1.8, 4, 400, (1, 0.03)))
    col *= (1 - 0.6 * raja)[..., None]; h -= raja * 7
    gap = st(3.4, 1.2, j)
    col *= (1 - 0.82 * gap)[..., None]; h -= gap * 13
    col *= (0.92 + 0.16 * fine)[..., None]
    save(out, 'madera', col, h, 0.86 + 0.08 * big, 0.6, 0.5, 0.7)


def fachada(out):
    """Bloque de apartamentos danado: 4 por 4 ventanas de 3.3 por 3.05 m, con vidrio, persianas, balcones y muros caidos."""
    big, mid, fine = noise(181, 2.5, 1, 40), noise(182, 2.0, 4, 400), noise(183, 1.4, 40)
    r = rng(190)
    pared = mixc(flatc(rgb(178, 170, 156)), rgb(200, 193, 179), big * 0.5 + mid * 0.5) * (0.94 + 0.12 * fine)[..., None]
    h = mid * 2 + fine * 0.6
    # Repello caido: se ve el block
    d = st(0.645, 0.657, noise(185, 2.2, 2, 160))
    bh = yy * 64; bw = xx * 32 + (np.floor(bh).astype(int) % 2) * 0.5
    jt = np.minimum(np.minimum(bh % 1, 1 - bh % 1) / 64, np.minimum(bw % 1, 1 - bw % 1) / 32) * N
    block = mixc(flatc(rgb(140, 134, 126)), rgb(160, 152, 141), rng(186).random((64, 33))[np.floor(bh).astype(int) % 64, np.floor(bw).astype(int) % 33])
    block *= (0.72 + 0.28 * st(0.4, 1.6, jt))[..., None]
    col = mixc(pared, block * (0.9 + 0.2 * fine)[..., None], d); h = h - d * (4 - 1.2 * st(0.4, 1.6, jt))
    rough = np.full((N, N), 0.92)
    cw = N // 4
    X, Y = np.meshgrid(np.arange(N), np.arange(N))
    # Canto de losa y columnas
    for i in range(4):
        y0 = (i + 1) * cw - 20
        m = (Y >= y0) & (Y < y0 + 16); col[m] = rgb(168, 163, 154) * (0.9 + 0.2 * mid[m])[:, None]; h[m] = 5 + mid[m] * 2
        m = (Y >= y0 + 16) & (Y < y0 + 19); col[m] *= 0.55
        x0 = i * cw - 9
        m = ((X - x0) % N) < 18; col[m] = col[m] * 0.55 + rgb(170, 165, 156) * 0.45; h[m] += 3
    marco = [rgb(222, 218, 208), rgb(120, 104, 88), rgb(96, 100, 104)]
    for i in range(4):
        for j in range(4):
            cx, cy = j * cw + cw // 2, i * cw + int(cw * 0.45)
            kind = r.random(); W, H = r.choice([58, 70, 82]), r.choice([44, 50, 56])
            U, V = X - cx, Y - cy
            if kind < 0.27:  # muro volado: cuarto a oscuras, con la losa de atras y cascotes
                e = noise(200 + i * 4 + j, 2.0, 4, 200)
                q = np.maximum(np.abs(U) / (W + 26), np.abs(V + 2) / (H + 18)) + (e - 0.5) * 0.7
                m = q < 1
                dep = np.clip((V + H) / (2 * H), 0, 1)
                col[m] = (rgb(52, 47, 42) * (0.45 + 0.9 * dep)[..., None] * (0.75 + 0.5 * mid)[..., None])[m]
                h[m] = -26 + dep[m] * 6 + mid[m] * 4
                ed = (q >= 1) & (q < 1.12); col[ed] = rgb(150, 143, 133) * (0.75 + 0.4 * fine[ed])[:, None]; h[ed] = -6 + mid[ed] * 5
                for _ in range(26):
                    x, y, s = cx + r.uniform(-W, W), cy + H * r.uniform(0.6, 1.1), r.uniform(3, 12)
                    mm = (np.abs(X - x) + np.abs(Y - y) * 1.6 < s) & m; col[mm] = rgb(158, 150, 139) * r.uniform(0.55, 0.95); h[mm] = -12 + r.uniform(0, 6)
                continue
            fr = marco[r.integers(3)]
            jamb = (np.abs(U) < W + 7) & (np.abs(V) < H + 7); col[jamb] = rgb(196, 189, 176) * (0.85 + 0.2 * mid[jamb])[:, None]; h[jamb] = 2.5
            sill = (np.abs(U) < W + 11) & (V > H + 5) & (V < H + 13); col[sill] = rgb(188, 182, 170); h[sill] = 8
            win = (np.abs(U) < W) & (np.abs(V) < H)
            h[win] = -11; col[win] = rgb(38, 42, 46); rough[win] = 0.12
            grad = np.clip((V + H) / (2 * H), 0, 1)
            col[win] = (rgb(64, 74, 84) * (1 - grad)[..., None] + rgb(26, 27, 28) * grad[..., None])[win]
            if r.random() < 0.55:  # cortina o persiana
                a = r.random() * 0.7 + 0.2; c = win & ((V + H) / (2 * H) < a) & ((U > -W * 0.1) | (r.random() < 0.5))
                pl = 0.78 + 0.22 * np.sin(U * 0.9); col[c] = (rgb(168, 156, 138) * r.uniform(0.6, 0.95) * pl[..., None])[c]; rough[c] = 0.5
            if r.random() < 0.45:  # vidrio roto
                a1 = np.arctan2(V - r.uniform(-20, 20), U - r.uniform(-30, 30)); rr = np.hypot(U, V)
                na = r.integers(8, 13); aa = np.sort(r.random(na)) * 6.283 - np.pi; rd = np.where(np.arange(na) % 2, r.uniform(9, 26, na), r.uniform(34, 95, na))
                lim = 1 / np.interp(a1.ravel(), np.r_[aa[-1] - 6.283, aa, aa[0] + 6.283], 1 / np.r_[rd[-1], rd, rd[0]]).reshape(N, N)
                br = win & (rr < lim); col[br] = rgb(17, 16, 15); rough[br] = 0.95; h[br] = -24
            bars = win & ((np.abs(U) < 2.2) | (np.abs(np.abs(U) - W) < 4) | (np.abs(np.abs(V) - H) < 4) | (np.abs(V + H * 0.35) < 1.8)); col[bars] = fr; h[bars] = -7; rough[bars] = 0.7
            if kind > 0.74:  # balcon con baranda
                lo = (np.abs(U) < W + 20) & (V > H * 0.42) & (V < H + 20)
                ba = lo & (((U + 1000) % 11 < 2.6) | (V < H * 0.42 + 5)); col[ba] = rgb(74, 70, 66); h[ba] = 12
                pi = lo & (V > H + 8); col[pi] = rgb(172, 166, 156) * (0.85 + 0.25 * mid[pi])[:, None]; h[pi] = 15
            st1 = np.clip(1 - (V - H - 13) / 90, 0, 1) * (V > H + 13) * (np.abs(U) < W + 4) * st(0.45, 0.75, noise(230 + i * 4 + j, 1.8, 3, 200, (1, 0.07)))
            col = mixc(col, rgb(92, 84, 74), st1 * 0.55)
    ck = cracks(187, 5, 300, 0.45, 1.2, 0.9) * (h > -3); col *= (1 - 0.6 * ck)[..., None]; h -= ck * 4
    ll = st(0.55, 0.85, noise(188, 1.9, 2, 200, (1, 0.06))) * (rough > 0.6); col = mixc(col, rgb(112, 104, 93), ll * 0.32)
    dust = st(0.5, 0.8, noise(189, 2.3, 1, 60)); col = mixc(col, rgb(182, 172, 156), dust * 0.25 * (rough > 0.6))
    save(out, 'fachada', col, h, rough, 0.5, 0.75, 0.9)


ALL = dict(madera=madera, fachada=fachada, escombro=escombro, calle=calle, tierra=tierra, grava=grava, nieve=nieve, concreto=concreto, fractura=fractura, adobe=adobe, roca=roca)
if __name__ == '__main__':
    for n in (sys.argv[2:] or ALL): ALL[n](sys.argv[1])
