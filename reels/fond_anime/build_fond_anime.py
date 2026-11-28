#!/usr/bin/env python3
"""
build_fond_anime.py — Fabrique UNE FOIS le fond animé du reel Salaf
(`public/salaf/fond_anime.mp4`), une boucle parfaite de 12 s tirée de l'image
actuelle du post (`public/salaf/background.jpg`). Tout est calculé en local :
aucune IA générative, aucun service payant.

Ce que la boucle ajoute à l'image fixe :
  1. Relief 2,5D : le ciel, les dunes et le sol se décalent selon leur
     profondeur pendant que la caméra tourne doucement autour des voyageurs
     (parallaxe réelle, pas un simple zoom).
  2. Les voyageurs détourés par Vision (macOS) restent nets au premier plan :
     derrière eux, le décor est reconstitué (remplissage par diffusion).
  3. Le manteau de l'homme ondule dans le vent, la queue du chameau bat.
  4. Des voiles de sable courent au ras du sol, de gauche à droite.
  5. L'air tremble au-dessus de l'horizon (voile de chaleur).
Écrit aussi `public/salaf/voile_sable.png`, la texture de sable des rafales.
Toutes les oscillations ont une période qui divise 12 s → raccord invisible.

Le fond est calculé en DOUBLE définition (1680 × 2508) à partir d'une image
agrandie (`source_hd.png`), pour que le gros plan d'ouverture reste net.

Usage (depuis reels/, sur le Mac : le détourage utilise Vision) :
    python3 fond_anime/build_fond_anime.py            # → public/salaf/fond_anime.mp4
    python3 fond_anime/build_fond_anime.py --apercu   # 4 images de contrôle seulement
"""
import glob
import multiprocessing
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
REELS = os.path.dirname(HERE)
SRC = os.path.join(REELS, "public", "salaf", "background.jpg")
SORTIE = os.path.join(REELS, "public", "salaf", "fond_anime.mp4")
VOILE = os.path.join(REELS, "public", "salaf", "voile_sable.png")
SOURCE_HD = os.path.join(HERE, "source_hd.png")   # image agrandie ×K (intermédiaire, non versionnée)

K = 2                     # le fond est calculé en double définition (1680 × 2508)
FPS = 30
T = 12.0                  # période de la boucle (s)
N = int(FPS * T)
X0, X1 = 280, 1120        # bande utile, en px de l'image d'ORIGINE (le 9:16 ne montre que le centre)
CAM_X, CAM_Y = 26.0, 7.0  # amplitude du mouvement de caméra (px d'origine)

TAU = 2 * np.pi
G = {}                    # données partagées avec les processus de rendu (fork)


def source_hd():
    """Image agrandie ×K. Si `source_hd.png` existe (par exemple produite par un
    agrandisseur à apprentissage automatique, voir agrandir_image.swift), on la
    prend telle quelle ; sinon agrandissement Lanczos + renforcement des contours."""
    base = Image.open(SRC).convert("RGB")
    cible = (base.width * K, base.height * K)
    if os.path.exists(SOURCE_HD):
        hd = Image.open(SOURCE_HD).convert("RGB")
        if hd.size != cible:
            hd = hd.resize(cible, Image.LANCZOS)
        return hd, base.size
    hd = base.resize(cible, Image.LANCZOS)
    hd = hd.filter(ImageFilter.UnsharpMask(radius=2.2, percent=85, threshold=1))
    hd = hd.filter(ImageFilter.UnsharpMask(radius=0.8, percent=45, threshold=1))
    hd.save(SOURCE_HD)
    return hd, base.size


def charger():
    """Image HD + masques HD de l'homme et du chameau (Vision, macOS)."""
    hd, (w, h) = source_hd()
    subprocess.run(["swift", os.path.join(HERE, "masques_sujets.swift"), SOURCE_HD, HERE, "sujet_hd"],
                   check=True, stdout=subprocess.DEVNULL)
    masques = [np.asarray(Image.open(p), dtype=np.float32) / 255.0
               for p in sorted(glob.glob(os.path.join(HERE, "sujet_hd_*.png")))]
    if len(masques) < 2:
        sys.exit("Vision n'a pas trouvé les deux sujets (homme, chameau)")
    # l'homme est le sujet le plus à gauche ; tout le reste = chameau
    masques.sort(key=lambda m: np.average(np.arange(m.shape[1]), weights=m.sum(axis=0) + 1e-6))
    man, camel = masques[0], np.maximum.reduce(masques[1:])
    img = np.asarray(hd, dtype=np.float32) / 255.0
    return img, camel, man, h, w


def fond_sans_sujets(img, sujets):
    """Efface les voyageurs : remplissage par diffusion multi-échelle + grain."""
    trou = ndi.binary_dilation(sujets > 0.08, iterations=12 * K)
    valide = (~trou).astype(np.float32)
    plaque = img.copy()
    reste = trou.copy()
    for sigma in (3 * K, 6 * K, 12 * K, 24 * K, 48 * K, 96 * K):
        den = ndi.gaussian_filter(valide, sigma)
        ok = reste & (den > 0.02)
        for c in range(3):
            num = ndi.gaussian_filter(img[..., c] * valide, sigma)
            plaque[..., c][ok] = (num / np.maximum(den, 1e-6))[ok]
        reste &= ~ok
    # un peu de grain pour imiter la texture peinte autour
    rng = np.random.default_rng(7)
    grain = ndi.gaussian_filter(rng.standard_normal(img.shape[:2]), 1.2 * K) * 0.035
    plaque[trou] += grain[trou][:, None]
    # Le remplissage (flou) ne sert que là où le sujet cachait vraiment le décor :
    # partout ailleurs on garde le sable d'origine, sinon un halo lisse entoure le sujet.
    cache = ndi.binary_dilation(sujets > 0.08, iterations=3 * K).astype(np.float32)
    cache = ndi.gaussian_filter(cache, 1.5 * K)[..., None]
    plaque = img * (1 - cache) + plaque * cache
    return np.clip(plaque, 0, 1), trou


def bruit_periodique(h, w, fx, fy, graine):
    """Bruit tuilable (périodique en x et y), étiré selon x → voiles de sable."""
    rng = np.random.default_rng(graine)
    kx = np.fft.fftfreq(w)[None, :]
    ky = np.fft.fftfreq(h)[:, None]
    spectre = 1.0 / (1.0 + (kx / fx) ** 2 + (ky / fy) ** 2) ** 1.4
    phase = np.exp(1j * TAU * rng.random((h, w)))
    n = np.real(np.fft.ifft2(spectre * phase))
    n = (n - n.mean()) / (n.std() + 1e-9)
    return n.astype(np.float32)


def texture_voile():
    """Nuage de sable tuilable (512², RVBA) : sert aux rafales et aux voiles du reel."""
    n = 512
    # Volutes larges et étirées dans le sens du vent, bords doux (sigmoïde, pas de seuil net)
    a = 0.85 * bruit_periodique(n, n, 0.0045, 0.016, 5) + 0.35 * bruit_periodique(n, n, 0.014, 0.05, 9)
    alpha = 0.92 / (1.0 + np.exp(-1.5 * (a - 0.15)))
    rvba = np.empty((n, n, 4), dtype=np.uint8)
    rvba[..., 0], rvba[..., 1], rvba[..., 2] = 226, 132, 40   # ambre clair mesuré sur l'image (#d2801a éclairci)
    rvba[..., 3] = (alpha * 255).astype(np.uint8)
    Image.fromarray(rvba).save(VOILE, optimize=True)
    print(f"✅ {VOILE}")


def echantillonner(img, ys, xs):
    out = np.empty(ys.shape + (3,), dtype=np.float32)
    for c in range(3):
        out[..., c] = ndi.map_coordinates(img[..., c], [ys, xs], order=1, mode="nearest")
    return out


def preparer():
    """Tout ce qui ne dépend pas du temps. Les coordonnées (yy, xx) sont en px
    d'ORIGINE mais échantillonnées K fois plus finement : toutes les amplitudes
    et fréquences ci-dessous restent donc exprimées à l'échelle de l'image d'origine."""
    img, camel, man, h, w = charger()
    sujets = np.maximum(camel, man)
    plaque, _ = fond_sans_sujets(img, sujets)
    yy, xx = np.mgrid[0:h * K, X0 * K:X1 * K].astype(np.float32) / K
    bande = (slice(None), slice(X0 * K, X1 * K))

    def prof(y):   # 0 = lointain (ciel), 1 = tout près (bas de l'image)
        return np.clip((y - 430) / (h - 430), 0, 1) ** 1.35

    G.update(
        img=img, sujets=sujets, plaque=plaque, yy=yy, xx=xx, h=h, w=w,
        pd=prof(yy) - prof(960.0),                 # pieds des voyageurs = point fixe
        # Zones qui bougent avec le vent
        w_man=man[bande] * np.clip((yy - 640) / 260, 0, 1) ** 1.1 * (0.35 + 0.65 * np.clip((xx - 450) / 140, 0, 1)),
        w_tail=camel[bande] * np.exp(-(((xx - 962) / 34) ** 2 + ((yy - 805) / 55) ** 2)),
        alpha_sujets=sujets[bande],
        chaleur=np.exp(-(((yy - 640) / 95) ** 2)),   # bande de l'horizon
        # Voiles de sable (deux échelles, vitesses multiples de la période)
        sable1=bruit_periodique(h, w, 0.005, 0.09, 11),
        sable2=bruit_periodique(h, w, 0.010, 0.16, 23),
        bande_sol=np.clip((yy - 720) / 300, 0, 1) * 0.20 + 0.03,
    )


def rendre(f):
    """Image n° f de la boucle (octets RVB)."""
    g = G
    yy, xx, w = g["yy"], g["xx"], g["w"]
    t = f / FPS
    ph = TAU * t / T
    # 1. caméra qui tourne autour des voyageurs (parallaxe selon la profondeur)
    cx = CAM_X * np.sin(ph)
    cy = CAM_Y * np.sin(2 * ph)
    # voile de chaleur : l'air tremble au-dessus de l'horizon (décor seul)
    brume = g["chaleur"] * (1.5 * np.sin(0.085 * xx + 0.33 * yy - 6 * ph)
                            + 0.9 * np.sin(0.19 * xx - 0.21 * yy + 9 * ph + 2.0))
    fond = echantillonner(g["plaque"], (yy - cy * g["pd"] - brume) * K, (xx - cx * g["pd"] - 0.4 * brume) * K)

    # 2. voyageurs : manteau dans le vent + queue du chameau
    dx = g["w_man"] * (2.6 * np.sin(0.045 * xx - 0.03 * yy - 3 * ph)
                       + 1.3 * np.sin(0.10 * xx + 0.05 * yy - 5 * ph + 1.3))
    dy = g["w_man"] * 1.5 * np.sin(0.06 * xx + 0.02 * yy - 4 * ph + 0.7)
    dx += g["w_tail"] * 7.0 * np.sin(2 * ph) * np.clip((yy - 770) / 70, 0, 1)
    sx, sy = (xx - dx) * K, (yy - dy) * K
    devant = echantillonner(g["img"], sy, sx)
    a = ndi.map_coordinates(g["sujets"], [sy, sx], order=1, mode="nearest")[..., None]
    a = np.maximum(a, g["alpha_sujets"][..., None] * (np.abs(dx) + np.abs(dy) < 0.01)[..., None])
    out = devant * a + fond * (1 - a)

    # 3. voiles de sable qui filent vers la droite (raccord : 1 et 2 tuiles par période)
    cis = 0.18 * yy   # voiles légèrement obliques, comme les traînées du tableau
    v1 = ndi.map_coordinates(g["sable1"], [yy, (xx + cis - w * t / T) % w], order=1, mode="wrap")
    v2 = ndi.map_coordinates(g["sable2"], [yy, (xx + cis - 2 * w * t / T) % w], order=1, mode="wrap")
    s = np.clip((v1 - 1.0) * 0.6, 0, 1) + np.clip((v2 - 1.2) * 0.5, 0, 1)
    s = (np.clip(s, 0, 1) * g["bande_sol"])[..., None]
    out = 1 - (1 - out) * (1 - s * COULEUR_SABLE)   # « écran » : poussière lumineuse
    return (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes()


COULEUR_SABLE = np.array([0.96, 0.74, 0.48], dtype=np.float32)


def main():
    apercu = "--apercu" in sys.argv
    texture_voile()
    preparer()
    larg, haut = (X1 - X0) * K, G["h"] * K

    if apercu:
        for f in (0, N // 4, N // 2, 3 * N // 4):
            Image.frombytes("RGB", (larg, haut), rendre(f)).save(
                os.path.join(HERE, f"apercu_{f:03d}.jpg"), quality=90)
        return

    ff = subprocess.Popen([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{larg}x{haut}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", SORTIE,
    ], stdin=subprocess.PIPE)
    # Les images sont indépendantes : on les calcule en parallèle (les processus
    # héritent des tableaux préparés grâce à « fork »), écrites dans l'ordre.
    with multiprocessing.get_context("fork").Pool(min(10, os.cpu_count() or 4)) as pool:
        for f, octets in enumerate(pool.imap(rendre, range(N), chunksize=2)):
            ff.stdin.write(octets)
            if f % 60 == 0:
                print(f"  image {f}/{N}", flush=True)
    ff.stdin.close()
    ff.wait()
    print(f"✅ {SORTIE}")


if __name__ == "__main__":
    main()
