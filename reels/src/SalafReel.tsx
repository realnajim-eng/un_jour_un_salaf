import { z } from "zod";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  Loop,
  OffthreadVideo,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * Reel « parole du Salaf » : l'image ACTUELLE du post (chamelier dans le désert),
 * plein écran en 9:16, à sa taille normale : cadrage FIXE (aucun zoom) et aucun
 * cadre de couleur.
 *  1. IMAGE — la première image est le paysage seul (c'est l'image figée qu'on voit
 *     avant que la vidéo démarre) ; le décor vit grâce au fond animé ;
 *  2. TEXTE — le nom, la formule arabe puis chaque mot de la parole naissent du
 *     sable au moment exact où la voix les prononce, et se figent en or ;
 *  3. OR — lettres en dégradé d'or, reflet qui glisse sur la phrase une fois dite ;
 *  4. PROFONDEUR — rayons de lumière dans la poussière, voiles et gros grains qui
 *     passent DEVANT le texte, vignette ;
 *  5. FIN — un coup de vent léger traverse le texte de gauche à droite, sans
 *     couvrir l'écran. Les lettres s'éparpillent UNE À UNE à mesure qu'il les
 *     atteint : chacune frémit, se détache, tourne et s'envole. La signature du
 *     compte vient au centre puis s'efface : la dernière image est identique à
 *     la première (relecture en boucle sans coupure).
 * Le fond (relief 2,5D, manteau dans le vent, voile de chaleur) est la boucle
 * `salaf/fond_anime.mp4` produite par fond_anime/build_fond_anime.py.
 * La couverture du reel est la composition fixe `SalafCouverture`.
 */

export const salafSchema = z.object({
  name: z.string(),
  generation: z.string(),
  // Formule arabe lue par la voix (fournie par build_salaf_reel.py) ; vide = déduite de generation
  honorific: z.string().default(""),
  quote: z.string(),
  book: z.string(),
  voice: z.string(),
  ambience: z.string(),
  quoteStart: z.number(), // secondes (dans la voix) : début de la lecture de la parole
  quoteEnd: z.number(), //   secondes (dans la voix) : fin de la lecture
  // [début, fin] de chaque mot (s), fourni par ElevenLabs ; vide = minutage estimé
  wordTimes: z.array(z.array(z.number())).default([]),
  // [début, fin] (s) du nom et de la formule arabe dans la voix ; vide = estimés
  nameTimes: z.array(z.number()).default([]),
  honorificTimes: z.array(z.number()).default([]),
});

type Props = z.infer<typeof salafSchema>;

// ── Chronologie ─────────────────────────────────────────────────────────────
export const LEAD = 0.5; //  s d'ouverture avant le premier mot de la voix
// 4,3 s (au lieu de 3,1) : 1,2 s de plus pour lire l'appel au partage sous la signature.
const SORTIE = 4.3; //       s : les lettres s'envolent, puis la signature vient au centre
export const TAIL = 1.6 + SORTIE; // s après le dernier mot (pause de lecture + sortie)
const PAUSE = 1.6; //        s où la parole complète reste lisible avant la bourrasque
const BALAYAGE = 0.9; //     s que met le vent à traverser le texte (de gauche à droite)
/** Durée totale du reel, en images. */
export const dureeSalaf = (quoteEnd: number, fps: number) => Math.ceil((LEAD + quoteEnd + TAIL) * fps);
/** Image servant de couverture : toute la parole formée, juste avant la rafale. */
export const imageCouverture = (quoteEnd: number, fps: number) => Math.round((LEAD + quoteEnd + 1.3) * fps);

const W = 1080;
const H = 1920;
const ENCRE = "#150800"; // contour des lettres (brun très sombre, moins dur que le noir)
const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// ── Image source : 1254 px de côté, avec une bordure colorée « cuite » dedans.
// MESURÉE : la bordure occupe les lignes 0 à 37 en haut (violet) et 1217 à 1253 en
// bas (orange). On ne montre que les lignes 44 à 1210 : quelques pixels de marge,
// car le relief du fond animé déplace légèrement le décor.
const SRC = 1254;
const SRC_HAUT = 44;
const SRC_BAS = 1210;
const S0 = H / (SRC_BAS - SRC_HAUT); // l'image utile remplit exactement la hauteur
// Fond animé : boucle de 12 s, bande x ∈ [280, 1120] de l'image source
const LOOP_S = 12;
const VID_X0 = 280;
const VID_W = 840;

const HONORIFIC_SAHABI = "رَضِيَ اللَّهُ عَنْهُ";
const HONORIFIC_OTHER = "رَحِمَهُ اللَّهُ";

// Instant figé (s) pour la couverture ; null = temps réel de la vidéo.
const TempsFige = createContext<number | null>(null);

const useSec = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fige = useContext(TempsFige);
  return fige ?? frame / fps;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const douceur = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
// Bosse douce 0→1→0 : monte de `debut` à `pic`, redescend jusqu'à `fin` (demi-sinus au carré).
const bosse = (s: number, debut: number, pic: number, fin: number) => {
  if (s <= debut || s >= fin) return 0;
  const x = s < pic ? (s - debut) / (pic - debut) : (fin - s) / (fin - pic);
  return Math.pow(Math.sin((Math.PI / 2) * x), 2);
};

// Contour net (16 directions) + ombre/halo.
const outline = (r: number, extra = "0 4px 22px rgba(0,0,0,0.6)", couleur = ENCRE) => {
  const parts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    parts.push(`${(Math.cos(a) * r).toFixed(2)}px ${(Math.sin(a) * r).toFixed(2)}px 0 ${couleur}`);
  }
  parts.push(extra);
  return parts.join(", ");
};

// ── Polices : on attend qu'elles soient chargées avant de rendre ────────────
const useFonts = () => {
  const [handle] = useState(() => delayRender("Chargement des polices"));
  useEffect(() => {
    Promise.all([
      document.fonts.load('60px "SalafAmiri"', "Aa«»"),
      document.fonts.load('50px "SalafAmiri"', HONORIFIC_SAHABI + HONORIFIC_OTHER + "عَنْهَا"),
      document.fonts.load('700 30px "Poppins"', "Un_Jour"),
    ])
      .catch(() => undefined)
      .finally(() => continueRender(handle));
  }, [handle]);
};

// ── Fond : boucle animée + caméra (près de l'homme → recul → lente avancée) ─
const Paysage: React.FC<{ images: number }> = ({ images }) => {
  const { fps } = useVideoConfig();
  // Cadrage FIXE, sans aucun zoom : l'image du post à sa taille normale, qui remplit
  // la hauteur de l'écran, sans sa bordure colorée du haut et du bas.
  const s = S0;
  const left = W / 2 - 700 * s; // centré sur les voyageurs (x source 700)
  const top = -SRC_HAUT * s;
  // Le fond est une boucle de 12 s : on la joue un nombre ENTIER de fois sur la durée
  // du reel (en l'accélérant ou la ralentissant un peu), pour que la relecture en
  // boucle du reel ne fasse aucun saut dans le décor.
  const tours = Math.max(1, Math.round(images / (LOOP_S * fps)));
  const parTour = Math.round(images / tours);
  return (
    <Loop durationInFrames={parTour}>
      <OffthreadVideo
        src={staticFile("salaf/fond_anime.mp4")}
        muted
        playbackRate={(LOOP_S * fps) / parTour}
        style={{
          position: "absolute",
          left: left + VID_X0 * s,
          top,
          width: VID_W * s,
          height: SRC * s,
          maxWidth: "none",
          // mêmes réglages que generate_image.py (saturation, contraste, luminosité)
          filter: "saturate(1.15) contrast(1.10) brightness(0.82)",
        }}
      />
    </Loop>
  );
};

// ── Vignette : assombrit les bords, concentre le regard ─────────────────────
const Vignette: React.FC = () => (
  <AbsoluteFill
    style={{
      background: "radial-gradient(ellipse 78% 64% at 50% 46%, rgba(0,0,0,0) 52%, rgba(22,7,0,0.62) 100%)",
    }}
  />
);

// ── Rayons de lumière dans la poussière (soleil hors champ, en haut à gauche) ─
const Rayons: React.FC = () => {
  const sec = useSec();
  const couche = (from: number, pas: number, alpha: number) =>
    `repeating-conic-gradient(from ${from.toFixed(2)}deg at -6% 14%, rgba(255,206,130,0) 0deg, rgba(255,206,130,${alpha}) ${
      pas * 0.22
    }deg, rgba(255,206,130,0) ${pas * 0.5}deg, rgba(255,206,130,0) ${pas}deg)`;
  const masque = "radial-gradient(ellipse 1500px 1500px at -6% 14%, #000 12%, rgba(0,0,0,0.5) 45%, transparent 78%)";
  return (
    <AbsoluteFill
      style={{
        mixBlendMode: "screen",
        opacity: 0.62 + 0.24 * Math.sin(sec * 0.9),
        filter: "blur(10px)",
        WebkitMaskImage: masque,
        maskImage: masque,
        background: `${couche(96 + 2.5 * Math.sin(sec * 0.5), 11, 0.26)}, ${couche(
          91 - 3 * Math.sin(sec * 0.37 + 1),
          17,
          0.2,
        )}`,
      }}
    />
  );
};

// ── Halo de lumière chaude qui respire ──────────────────────────────────────
const Lumiere: React.FC = () => {
  const sec = useSec();
  const pulse = 0.5 + 0.5 * Math.sin(sec * ((2 * Math.PI) / 7));
  return (
    <AbsoluteFill
      style={{
        background:
          "radial-gradient(ellipse 900px 1100px at -120px 380px, rgba(255,190,100,0.38), rgba(255,150,60,0.10) 45%, rgba(0,0,0,0) 70%)",
        opacity: 0.35 + 0.45 * pulse,
        mixBlendMode: "screen",
      }}
    />
  );
};

// ── Voile de sable texturé qui défile (texture tuilable voile_sable.png) ────
const Voile: React.FC<{
  vitesse: number; // px/s vers la droite
  derive?: number; // px/s vers le bas
  tuile: number; //   taille d'une tuile à l'écran
  opacity: number;
  blend?: "screen" | "normal";
  decal?: number;
}> = ({ vitesse, derive = 0, tuile, opacity, blend = "normal", decal = 0 }) => {
  const sec = useSec();
  const mod = (v: number) => ((v % tuile) + tuile) % tuile;
  const ox = Math.round(mod(sec * vitesse + decal));
  const oy = Math.round(mod(sec * derive + decal * 0.6));
  const tuiles = [];
  for (let i = -1; i * tuile + ox < W; i++) {
    for (let j = -1; j * tuile + oy < H; j++) {
      tuiles.push(
        <Img
          key={`${i}_${j}`}
          src={staticFile("salaf/voile_sable.png")}
          style={{
            position: "absolute",
            left: i * tuile + ox,
            top: j * tuile + oy,
            width: tuile,
            height: tuile,
            maxWidth: "none",
          }}
        />,
      );
    }
  }
  return <AbsoluteFill style={{ opacity, mixBlendMode: blend }}>{tuiles}</AbsoluteFill>;
};

// ── Sable soulevé par le vent (vent de gauche à droite, comme dans l'image) ─
const NB_GRAINS = 240;
const Sable: React.FC = () => {
  const sec = useSec();
  const grains = [];
  for (let i = 0; i < NB_GRAINS; i++) {
    const depth = random(`d${i}`); // 0 = loin, 1 = près
    const streak = random(`s${i}`) < 0.18; // quelques traînées allongées
    const speed = 120 + depth * 520; // px/s
    const span = W + 300;
    const x = ((random(`x${i}`) * span + sec * speed) % span) - 150;
    const baseY = 500 + random(`y${i}`) * 1400; // surtout sur les dunes
    const y =
      baseY +
      sec * (18 + depth * 40) * 0.6 + // légère descente
      Math.sin(sec * (0.8 + random(`w${i}`) * 1.6) + i) * (6 + depth * 14);
    const size = 1.2 + depth * 3.2;
    const alpha = 0.18 + depth * 0.5;
    grains.push(
      <div
        key={i}
        style={{
          position: "absolute",
          left: x,
          top: y % H,
          width: streak ? size * (5 + depth * 8) : size,
          height: size,
          borderRadius: size,
          background: streak
            ? `linear-gradient(90deg, rgba(225,165,95,0), rgba(230,170,100,${alpha * 0.8}))`
            : `rgba(235,180,110,${alpha})`,
          transform: "rotate(6deg)",
          filter: depth > 0.8 ? "blur(1.5px)" : undefined,
        }}
      />,
    );
  }
  return <AbsoluteFill>{grains}</AbsoluteFill>;
};

// ── Gros grains flous, tout près de l'objectif : ils passent DEVANT le texte ─
const SableDevant: React.FC = () => {
  const sec = useSec();
  const grains = [];
  for (let i = 0; i < 16; i++) {
    const r = (n: string) => random(`av-${i}-${n}`);
    const speed = 700 + r("v") * 800;
    const span = W + 700;
    const x = ((r("x") * span + sec * speed) % span) - 350;
    const y = r("y") * H + Math.sin(sec * (1 + r("w")) + i) * 40 + sec * 30;
    const size = 12 + r("s") * 26;
    grains.push(
      <div
        key={i}
        style={{
          position: "absolute",
          left: x,
          top: y % H,
          width: size * (1.6 + r("l") * 2.4),
          height: size,
          borderRadius: size,
          background: `rgba(238,186,120,${0.2 + r("a") * 0.25})`,
          filter: `blur(${(size * 0.42).toFixed(1)}px)`,
          transform: "rotate(5deg)",
        }}
      />,
    );
  }
  return <AbsoluteFill>{grains}</AbsoluteFill>;
};

// ── Texte ───────────────────────────────────────────────────────────────────
// Durée relative de chaque mot (longueur + pauses de ponctuation), utilisée
// seulement quand le moteur de voix ne fournit pas le minutage mot à mot.
const poids = (w: string) => {
  let p = w.replace(/[«»]/g, "").length + 2;
  if (/[,;:]$/.test(w.replace(/ ?»$/, ""))) p += 5;
  if (/[.!?…]$/.test(w.replace(/ ?»$/, ""))) p += 9;
  return p;
};

const tailleCitation = (quote: string) =>
  quote.length > 250 ? 56 : quote.length > 180 ? 62 : quote.length > 110 ? 70 : 78;

// Éclat 0→1→0 autour d'un intervalle [début, fin] (s), points toujours croissants.
const eclatSur = (sec: number, t0: number, t1: number) => {
  const pic = t0 + Math.min(0.06, (t1 - t0) / 2);
  const tenue = Math.max(t1, pic + 0.01);
  return interpolate(sec, [t0 - 0.08, pic, tenue, tenue + 0.22], [0, 1, 1, 0], CLAMP);
};

// Halo lumineux du mot lu : cœur blanc, auréole or, rayonnement orangé.
const halo = (e: number) =>
  `0 0 ${14 * e}px rgba(255,248,220,${0.95 * e}), 0 0 ${36 * e}px rgba(255,200,70,${0.9 * e}), 0 0 ${
    80 * e
  }px rgba(255,140,20,${0.6 * e}), 0 0 24px rgba(40,14,0,0.9), 0 5px 14px rgba(0,0,0,0.75)`;

// Jaune vif (choisi le 2026-11-29 : l'or puis le blanc se confondaient avec le sable) :
// dégradé vertical + reflet oblique qui traverse le mot (reflet 0→1).
const orMetal = (reflet: number): React.CSSProperties => ({
  backgroundImage:
    "linear-gradient(105deg, rgba(255,255,255,0) 42%, rgba(255,255,255,0.95) 50%, rgba(255,255,255,0) 58%), " +
    "linear-gradient(180deg, #FFFFD6 25%, #FFF36B 60%, #FFE21A 92%)",
  backgroundSize: "300% 100%, 100% 100%",
  backgroundPosition: `${((1 - reflet) * 100).toFixed(2)}% 0, 0 0`,
  backgroundRepeat: "no-repeat",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  WebkitTextFillColor: "transparent",
  color: "transparent",
});

// Grains portés par le vent : chacun file vers SA place dans le mot et y arrive
// au moment où le front d'écriture y passe (p = avancée du front, 0→1).
const GrainsVent: React.FC<{ graine: number; p: number; rtl?: boolean }> = ({ graine, p, rtl }) => {
  if (p <= 0 || p >= 1) return null;
  return (
    <>
      {Array.from({ length: 18 }, (_, k) => {
        const r = (n: string) => random(`g-${graine}-${k}-${n}`);
        const x = r("x"); // place dans le mot (0 = gauche, 1 = droite)
        const arrivee = 0.12 + 0.85 * (rtl ? 1 - x : x);
        const u = (p - (arrivee - 0.55)) / 0.55; // 0 = part, 1 = se pose
        if (u <= 0 || u >= 1) return null;
        const loin = 110 + r("d") * 260;
        const haut = (r("h") - 0.5) * 170;
        const reste = (1 - u) * (1 - u);
        const size = 2.5 + r("s") * 4;
        return (
          <span
            key={k}
            style={{
              position: "absolute",
              left: `${3 + x * 94}%`,
              top: `${30 + r("y") * 42}%`,
              width: size * (1 + 5 * reste), // traînée tant qu'il file, point quand il se pose
              height: size,
              borderRadius: size,
              background: "linear-gradient(90deg, rgba(255,200,90,0), rgba(255,226,150,0.98))",
              boxShadow: "0 0 7px rgba(255,186,70,0.9)",
              transform: `translate(${(-reste * loin).toFixed(1)}px, ${(reste * haut - 18 * Math.sin(Math.PI * u)).toFixed(1)}px)`,
              opacity: Math.min(1, u * 4),
              pointerEvents: "none",
            }}
          />
        );
      })}
    </>
  );
};

// Grains emportés quand le mot se disperse (fin du reel).
const GrainsDepart: React.FC<{ graine: number; q: number }> = ({ graine, q }) => {
  if (q <= 0 || q >= 1) return null;
  return (
    <>
      {Array.from({ length: 12 }, (_, k) => {
        const r = (n: string) => random(`d-${graine}-${k}-${n}`);
        const size = 3 + r("s") * 4.5;
        return (
          <span
            key={k}
            style={{
              position: "absolute",
              left: `${5 + r("x") * 90}%`,
              top: `${32 + r("y") * 40}%`,
              width: size * (1 + 2 * q),
              height: size,
              borderRadius: size,
              background: "rgba(255,214,120,0.95)",
              boxShadow: "0 0 6px rgba(255,180,60,0.9)",
              transform: `translate(${(q * (150 + r("d") * 230)).toFixed(1)}px, ${(q * (r("h") - 0.5) * 150 - 30 * q * q).toFixed(1)}px)`,
              opacity: Math.sin(Math.PI * q),
              pointerEvents: "none",
            }}
          />
        );
      })}
    </>
  );
};

// Poussière d'or qui retombe du mot juste après sa formation.
const Retombee: React.FC<{ graine: number; age: number }> = ({ graine, age }) => {
  if (age <= 0 || age >= 0.95) return null;
  return (
    <>
      {Array.from({ length: 8 }, (_, k) => {
        const r = (n: string) => random(`r-${graine}-${k}-${n}`);
        const vie = 0.55 + r("v") * 0.4;
        const u = age / vie;
        if (u >= 1) return null;
        const size = 2 + r("s") * 3;
        return (
          <span
            key={k}
            style={{
              position: "absolute",
              left: `${6 + r("x") * 88}%`,
              top: `${66 + r("y") * 14}%`,
              width: size,
              height: size,
              borderRadius: size,
              background: "rgba(255,220,140,0.95)",
              transform: `translate(${(u * (14 + r("w") * 34)).toFixed(1)}px, ${(u * u * (40 + r("g") * 60)).toFixed(1)}px)`,
              opacity: (1 - u) * 0.85,
              pointerEvents: "none",
            }}
          />
        );
      })}
    </>
  );
};

// Étincelles dorées qui s'envolent du mot au moment où il est prononcé.
const Etincelles: React.FC<{ graine: number; age: number }> = ({ graine, age }) => {
  if (age < 0 || age > 1.1) return null;
  return (
    <>
      {Array.from({ length: 7 }, (_, k) => {
        const r = (n: string) => random(`e-${graine}-${k}-${n}`);
        const vie = 0.6 + r("v") * 0.5;
        const p = age / vie;
        if (p > 1) return null;
        const size = 4 + r("s") * 6;
        return (
          <span
            key={k}
            style={{
              position: "absolute",
              left: `${8 + r("x") * 84}%`,
              top: `${35 + r("y") * 40}%`,
              width: size,
              height: size,
              borderRadius: size,
              background: "radial-gradient(circle, #FFFBE6 0%, #FFD342 45%, rgba(255,160,30,0) 75%)",
              transform: `translate(${(r("dx") - 0.5) * 60 * p}px, ${-(50 + r("h") * 70) * p}px) scale(${1 - 0.6 * p})`,
              opacity: (1 - p) * (p < 0.1 ? p * 10 : 1),
              pointerEvents: "none",
            }}
          />
        );
      })}
    </>
  );
};

// Marges internes des calques de texte : sans elles, le dégradé d'or serait coupé
// sur les harakāt et sur les débords de l'italique (compensées par une marge négative).
const PAD = "0.3em 0.14em";
const MARGE = "-0.3em -0.14em";

/**
 * Un mot en or.
 *  - NAISSANCE (0,55 s) : un front d'écriture traverse le mot dans le sens de
 *    lecture. Devant lui, les lettres ne sont encore que des grains brillants ;
 *    derrière lui, elles sont nettes et dorées. Une lueur suit le front, et des
 *    grains portés par le vent viennent s'y poser.
 *  - ÉCLAT : le mot s'embrase quand la voix le prononce, puis un peu de
 *    poussière d'or en retombe.
 *  - DÉPART : il se disperse et s'envole avec la rafale finale.
 * Il occupe toujours sa place dans la mise en page, même invisible.
 */
const NAISSANCE = 0.55;
const Mot: React.FC<{
  texte: string;
  graine: number;
  sec: number;
  naissance: number; // s : instant où le mot a fini de se former
  depart: number; //    s : instant où il commence à se disperser
  eclat?: number;
  reflet?: number;
  contour: number;
  parle?: number; //    s : instant où il est prononcé (étincelles)
  style?: React.CSSProperties;
  dir?: "rtl";
}> = ({ texte, graine, sec, naissance, depart, eclat = 0, reflet = 0, contour, parle, style, dir }) => {
  const rtl = dir === "rtl";
  const p = interpolate(sec, [naissance - NAISSANCE, naissance], [0, 1], CLAMP);
  const q = interpolate(sec, [depart, depart + 0.5], [0, 1], CLAMP);
  const enCours = p > 0 && p < 1;
  const visible = p > 0 && q < 1;
  const pe = p * p * (3 - 2 * p); //            avancée lissée du front
  const front = lerp(-30, 104, pe); //          position du front (% de la largeur du mot)
  const ang = rtl ? 270 : 90; //                 l'arabe s'écrit de droite à gauche
  // lettres nettes : tout ce que le front a déjà dépassé
  const masqueNet = enCours ? `linear-gradient(${ang}deg, #000 ${front}%, transparent ${front + 16}%)` : undefined;
  // lettres en grains : une bande juste devant le front
  const masqueGrains = `linear-gradient(${ang}deg, transparent ${front - 8}%, #000 ${front + 6}%, #000 ${
    front + 24
  }%, transparent ${front + 52}%)`;
  // Dispersion finale
  const k = Math.pow(q, 1.2) * 300;
  const pop = Math.sin(Math.min(1, eclat) * Math.PI * 0.5);
  const pose = enCours ? 0 : interpolate(sec, [naissance, naissance + 0.22], [1, 0], CLAMP); // léger rebond à l'arrivée
  const dx = q * q * 120;
  const dy = -q * q * 26 - 7 * pop;
  const fid = `sable-${graine}`;
  const calque: React.CSSProperties = { position: "absolute", inset: 0, padding: PAD, whiteSpace: "nowrap" };
  return (
    <span style={{ position: "relative", display: "inline-block", ...style }} dir={dir}>
      {visible && (enCours || k > 0.5) ? (
        <svg width="0" height="0" style={{ position: "absolute" }}>
          <defs>
            {/* grains du front d'écriture */}
            <filter id={`${fid}-n`} x="-40%" y="-70%" width="180%" height="240%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={graine + 3} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={150 - 60 * pe} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            {/* dispersion finale */}
            <filter id={`${fid}-d`} x="-60%" y="-90%" width="220%" height="280%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed={graine + 9} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={k} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
      ) : null}
      {/* nappe de lumière derrière le mot prononcé */}
      <span
        style={{
          position: "absolute",
          left: -18,
          right: -18,
          top: "8%",
          bottom: "2%",
          borderRadius: 40,
          background:
            "radial-gradient(ellipse at center, rgba(255,196,70,0.75), rgba(255,150,30,0.35) 55%, rgba(255,140,0,0) 75%)",
          filter: "blur(10px)",
          opacity: eclat,
        }}
      />
      {/* A. lettres en grains, devant le front (seulement pendant la naissance) */}
      {enCours ? (
        <span style={{ position: "absolute", inset: 0, margin: MARGE, filter: `url(#${fid}-n)` }}>
          <span
            aria-hidden
            style={{
              ...calque,
              color: "#FFE7A6",
              textShadow: "0 0 10px rgba(255,190,70,0.95), 0 0 2px rgba(120,60,0,0.9)",
              WebkitMaskImage: masqueGrains,
              maskImage: masqueGrains,
            }}
          >
            {texte}
          </span>
        </span>
      ) : null}
      {/* B. lettres nettes, derrière le front */}
      <span
        style={{
          position: "relative",
          display: "inline-block",
          margin: MARGE,
          opacity: visible ? 1 - Math.pow(q, 1.6) : 0,
          transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${1 + 0.07 * pop + 0.035 * pose})`,
          filter: k > 0.5 ? `url(#${fid}-d)` : undefined,
          WebkitMaskImage: masqueNet,
          maskImage: masqueNet,
        }}
      >
        {/* 1. contour sombre + halo */}
        <span aria-hidden style={{ ...calque, color: ENCRE, textShadow: outline(contour, halo(eclat)) }}>
          {texte}
        </span>
        {/* 2. or métallique */}
        <span
          style={{ position: "relative", display: "inline-block", padding: PAD, whiteSpace: "nowrap", ...orMetal(reflet) }}
        >
          {texte}
        </span>
        {/* 3. incandescence quand le mot est prononcé */}
        <span aria-hidden style={{ ...calque, color: "#FFFDF4", opacity: eclat }}>
          {texte}
        </span>
      </span>
      {/* lueur qui suit le front d'écriture */}
      {enCours ? (
        <span
          style={{
            position: "absolute",
            [rtl ? "right" : "left"]: `calc(${front + 8}% - 45px)`,
            top: "12%",
            bottom: "8%",
            width: 90,
            borderRadius: 45,
            background:
              "radial-gradient(ellipse at center, rgba(255,250,225,0.95), rgba(255,200,80,0.55) 45%, rgba(255,150,30,0) 72%)",
            filter: "blur(7px)",
            mixBlendMode: "screen",
            opacity: Math.sin(Math.PI * p),
            pointerEvents: "none",
          }}
        />
      ) : null}
      <GrainsVent graine={graine} p={p} rtl={rtl} />
      <Retombee graine={graine} age={sec - naissance} />
      <GrainsDepart graine={graine + 5000} q={q} />
      {parle !== undefined ? <Etincelles graine={graine} age={sec - parle} /> : null}
    </span>
  );
};

// Position mesurée de chaque lettre dans le bloc de texte (x, y entre 0 et 1).
type Positions = Record<string, [number, number]>;

/**
 * Le même mot que <Mot>, mais découpé en lettres indépendantes pour la fin :
 * quand le vent (qui traverse le texte de gauche à droite) atteint une lettre,
 * elle frémit, se détache, tourne sur elle-même et s'envole en s'effaçant.
 * L'arabe est une écriture liée : on y détache les MOTS entiers, pas les lettres.
 */
const Lettres: React.FC<{
  texte: string;
  graine: number;
  contour: number;
  sec: number;
  efface: number;
  pos: Positions | null;
  style?: React.CSSProperties;
  dir?: "rtl";
}> = ({ texte, graine, contour, sec, efface, pos, style, dir }) => {
  const morceaux = dir === "rtl" ? texte.split(/( )/) : Array.from(texte);
  const calque: React.CSSProperties = { position: "absolute", inset: 0, padding: PAD, whiteSpace: "pre", zIndex: 0 };
  return (
    <span style={{ position: "relative", display: "inline-block", whiteSpace: "nowrap", ...style }} dir={dir}>
      {morceaux.map((ch, k) => {
        if (ch === " ") return " ";
        const id = `${graine}:${k}`;
        const r = (n: string) => random(`vol-${id}-${n}`);
        const [x, y] = pos?.[id] ?? [0.5, 0.5];
        // Le vent arrive par la gauche ; il atteint un peu plus tôt le haut du texte.
        const t0 = efface + BALAYAGE * x + 0.1 * y + (r("j") - 0.5) * 0.12;
        const vie = 0.8 + 0.35 * r("v");
        const fremit = interpolate(sec, [t0 - 0.2, t0], [0, 1], CLAMP); // avant de partir
        const u = interpolate(sec, [t0, t0 + vie], [0, 1], CLAMP); //      envol
        let transform: string | undefined;
        if (u > 0) {
          const dx = Math.pow(u, 1.7) * (320 + r("dx") * 460);
          const dy = -Math.pow(u, 1.3) * (30 + r("dy") * 170) + Math.sin(u * 7 + r("p") * 6.28) * 16 * u;
          // chaque lettre tourne franchement (120° à 340°), dans un sens ou dans l'autre
          const rot = u * (r("sens") < 0.5 ? -1 : 1) * (120 + r("rot") * 220);
          transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${(
            1 -
            0.5 * u
          ).toFixed(3)})`;
        } else if (fremit > 0) {
          transform = `translate(${(2.5 * fremit).toFixed(1)}px, 0) rotate(${(
            Math.sin(fremit * Math.PI * 3) *
            4 *
            fremit
          ).toFixed(2)}deg)`;
        }
        return (
          <span
            key={k}
            data-lettre={id}
            style={{
              position: "relative",
              display: "inline-block",
              transform,
              opacity: u > 0 ? 1 - Math.pow(u, 2.2) : undefined,
            }}
          >
            <span style={{ position: "relative", display: "inline-block", margin: MARGE }}>
              <span aria-hidden style={{ ...calque, color: ENCRE, textShadow: outline(contour, halo(0)) }}>
                {ch}
              </span>
              <span
                style={{
                  position: "relative",
                  zIndex: 1, // l'or de chaque lettre reste au-dessus du contour de ses voisines
                  display: "inline-block",
                  padding: PAD,
                  whiteSpace: "pre",
                  ...orMetal(0),
                }}
              >
                {ch}
              </span>
            </span>
          </span>
        );
      })}
    </span>
  );
};

const JAMAIS = 1e9; // « depart » d'un mot qui ne se disperse pas tout seul (c'est la bourrasque qui l'emporte)

const Texte: React.FC<Props & { efface: number }> = ({
  name,
  generation,
  honorific: honorificProp,
  quote,
  book,
  quoteStart,
  quoteEnd,
  wordTimes,
  nameTimes,
  honorificTimes,
  efface,
}) => {
  const sec = useSec();
  const dit = LEAD + quoteEnd; // instant où le dernier mot est prononcé

  const words = quote.trim().split(/\s+/);
  words[0] = "« " + words[0];
  words[words.length - 1] = words[words.length - 1] + " »";
  const w = words.map(poids);
  const total = w.reduce((a, b) => a + b, 0);
  const exacts = wordTimes.length === words.length;
  const n = words.length;
  // Ponctuation française isolée ( : ; ! ? ») : collée au mot qui la précède par une
  // espace insécable, pour ne jamais commencer une ligne par un signe.
  const colle = (i: number) => i > 0 && i < words.length && /^[:;!?»]+( »)?$/.test(words[i]);

  const fs = tailleCitation(quote);
  // Source découpée en mots : les longues (jusqu'à 95 caractères) passent à la
  // ligne au lieu de déborder de l'écran (avant : un seul bloc sans retour).
  const motsSource = `— ${book}`.split(/\s+/);
  const honorific = honorificProp || (generation === "sahabi" ? HONORIFIC_SAHABI : HONORIFIC_OTHER);

  // Nom et formule : instants de la voix (ou estimation si la voix ne les fournit pas)
  const nt = nameTimes.length === 2 ? nameTimes : [0, quoteStart * 0.4];
  const ht = honorificTimes.length === 2 ? honorificTimes : [quoteStart * 0.42, quoteStart * 0.8];
  const motsNom = name.split(/\s+/);
  const eNom = eclatSur(sec, LEAD + nt[0], LEAD + nt[1]);
  const refletNom = interpolate(sec, [LEAD + nt[1] + 0.25, LEAD + nt[1] + 0.9], [0, 1], CLAMP);

  const ligneNom: React.CSSProperties = {
    position: "absolute",
    top: 0,
    width: "100%",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    gap: 30,
  };
  const styleFormule: React.CSSProperties = { fontFamily: "SalafAmiri", fontSize: 54, lineHeight: 1, paddingTop: 2 };
  const styleParole: React.CSSProperties = {
    position: "relative",
    paddingTop: 190, // (pas une marge : elle fusionnerait avec le bloc et décalerait le nom)
    marginLeft: 48,
    marginRight: 48,
    textAlign: "center",
    fontFamily: "SalafAmiri",
    fontSize: fs,
    lineHeight: 1.36,
    // lignes de longueur équilibrée (pas de mot orphelin sur la dernière ligne)
    textWrap: "balance",
  };

  // ── Fin : le texte découpé en lettres, monté un peu avant que le vent se lève ──
  const blocRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Positions | null>(null);
  const monte = sec > efface - 0.4;
  useLayoutEffect(() => {
    if (!monte) return;
    // On mesure où se trouve chaque lettre (une fois les polices chargées) : le vent
    // les emporte dans l'ordre où il les atteint, de gauche à droite.
    const h = delayRender("Mesure des lettres");
    let vivant = true;
    Promise.all([
      document.fonts.load('60px "SalafAmiri"', "Aa«»"),
      document.fonts.load('50px "SalafAmiri"', HONORIFIC_SAHABI + HONORIFIC_OTHER + "عَنْهَا"),
    ])
      .catch(() => undefined)
      .then(() => {
        const bloc = blocRef.current;
        if (!vivant || !bloc) return;
        const cadre = bloc.getBoundingClientRect();
        const p: Positions = {};
        bloc.querySelectorAll<HTMLElement>("[data-lettre]").forEach((el) => {
          const b = el.getBoundingClientRect();
          p[el.dataset.lettre as string] = [
            (b.left + b.width / 2 - cadre.left) / cadre.width,
            (b.top + b.height / 2 - cadre.top) / Math.max(1, cadre.height),
          ];
        });
        setPos(p);
      })
      .finally(() => continueRender(h));
    return () => {
      vivant = false;
    };
  }, [monte, quote, name, honorific, book, fs]);
  const commun = { sec, efface, pos };
  const enLettres = (
    <>
      <div style={ligneNom}>
        <span style={{ fontFamily: "SalafAmiri", fontSize: 74 }}>
          {motsNom.map((m, j) => (
            <span key={j}>
              <Lettres texte={m} graine={900 + j} contour={3} {...commun} />{" "}
            </span>
          ))}
        </span>
        <Lettres texte={honorific} graine={990} contour={3} dir="rtl" style={styleFormule} {...commun} />
      </div>
      <div style={styleParole}>
        {words.map((word, i) =>
          colle(i) ? null : (
            <span key={i}>
              <span style={{ whiteSpace: "nowrap" }}>
                <Lettres texte={word} graine={i} contour={3} {...commun} />
                {colle(i + 1) ? (
                  <>
                    {"\u00A0"}
                    <Lettres texte={words[i + 1]} graine={i + 1} contour={3} {...commun} />
                  </>
                ) : null}
              </span>{" "}
            </span>
          ),
        )}
        <div style={{ marginTop: 40, fontSize: 44 }}>
          {motsSource.map((m, k) => (
            <span key={k}>
              <Lettres texte={m} graine={2000 + k} contour={2.6} {...commun} />{" "}
            </span>
          ))}
        </div>
      </div>
    </>
  );

  // Un mot de la parole, animé (naissance, éclat, reflet) selon l'instant où la voix le dit
  const cumul = w.map((_, i) => w.slice(0, i).reduce((a, b) => a + b, 0));
  const motAnime = (i: number) => {
    const t0 = LEAD + (exacts ? wordTimes[i][0] : quoteStart + ((quoteEnd - quoteStart) * cumul[i]) / total);
    const t1 =
      LEAD + (exacts ? wordTimes[i][1] : quoteStart + ((quoteEnd - quoteStart) * (cumul[i] + w[i])) / total);
    const r0 = dit + 0.15 + (0.5 * i) / n; // le reflet parcourt la phrase dans l'ordre de lecture
    return (
      <Mot
        texte={words[i]}
        graine={i}
        sec={sec}
        naissance={t0 + 0.08}
        depart={JAMAIS}
        eclat={eclatSur(sec, t0, t1)}
        reflet={interpolate(sec, [r0, r0 + 0.5], [0, 1], CLAMP)}
        contour={3}
        parle={t0}
      />
    );
  };
  let lettres = 0;
  // Nom + formule arabe + parole + source, mot par mot (naissance, éclat, reflet).
  const contenu = (
    <>
      {/* Nom + bénédiction arabe (avec harakāt) */}
      <div style={ligneNom}>
        <span style={{ fontFamily: "SalafAmiri", fontSize: 74 }}>
          {motsNom.map((m, j) => {
            const debut = LEAD + nt[0] + ((nt[1] - nt[0]) * lettres) / name.length;
            lettres += m.length + 1;
            return (
              <span key={j}>
                <Mot
                  texte={m}
                  graine={900 + j}
                  sec={sec}
                  // Accroche : le nom est déjà formé dès la 1re image (il s'illumine
                  // toujours quand la voix le prononce). Avant : naissance={debut + 0.06}.
                  naissance={0 * debut}
                  depart={JAMAIS}
                  eclat={eNom * 0.75}
                  reflet={refletNom}
                  contour={3}
                />{" "}
              </span>
            );
          })}
        </span>
        <Mot
          texte={honorific}
          graine={990}
          sec={sec}
          naissance={0} // accroche : formule visible dès la 1re image (avant : LEAD + ht[0] + 0.1)
          depart={JAMAIS}
          eclat={eclatSur(sec, LEAD + ht[0], LEAD + ht[1])}
          reflet={interpolate(sec, [LEAD + ht[1] + 0.2, LEAD + ht[1] + 0.85], [0, 1], CLAMP)}
          contour={3}
          parle={LEAD + ht[0]}
          dir="rtl"
          style={styleFormule}
        />
      </div>

      {/* Parole : chaque mot naît du sable quand la voix le prononce */}
      <div style={styleParole}>
        {words.map((_, i) =>
          colle(i) ? null : (
            <span key={i}>
              <span style={{ whiteSpace: "nowrap" }}>
                {motAnime(i)}
                {colle(i + 1) ? (
                  <>
                    {"\u00A0"}
                    {motAnime(i + 1)}
                  </>
                ) : null}
              </span>{" "}
            </span>
          ),
        )}
        <div style={{ marginTop: 40, fontSize: 44 }}>
          {motsSource.map((m, k) => (
            <span key={k}>
              <Mot
                texte={m}
                graine={2000 + k}
                sec={sec}
                naissance={dit + 0.5}
                depart={JAMAIS}
                reflet={interpolate(sec, [dit + 0.7, dit + 1.25], [0, 1], CLAMP)}
                contour={2.6}
              />{" "}
            </span>
          ))}
        </div>
      </div>
    </>
  );

  // ── Coup de vent léger : un voile de sable discret traverse le texte ──
  const b = interpolate(sec, [efface - 0.1, efface + BALAYAGE + 0.5], [0, 1], CLAMP);
  const F = lerp(-20, 125, b); // position du voile, en % de la largeur de l'écran
  const souffle = b > 0 && b < 1;
  const masqueVoile = `linear-gradient(90deg, transparent ${F - 45}%, #000 ${F - 10}%, #000 ${F + 2}%, transparent ${F + 26}%)`;
  const vertical = "linear-gradient(180deg, transparent 0%, #000 26%, #000 74%, transparent 100%)";
  const envol = sec >= efface; // à partir d'ici, ce sont les lettres détachées qu'on voit

  return (
    <AbsoluteFill>
      <div
        ref={blocRef}
        style={{
          position: "absolute",
          top: 300,
          left: 0,
          right: 0,
          // sans crénage ni ligatures : le mot entier et ses lettres détachées se superposent exactement
          fontKerning: "none",
          fontVariantLigatures: "none",
        }}
      >
        {/* Accroche : libellé entre deux filets, visible dès la 1re image ; il
            s'efface quand le vent se lève */}
        <div
          style={{
            position: "absolute",
            top: -74,
            width: "100%",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 24,
            opacity: interpolate(sec, [efface - 0.3, efface + 0.3], [1, 0], CLAMP),
          }}
        >
          <div style={{ width: 110, height: 2, background: "linear-gradient(90deg, rgba(255,226,160,0), #FFE2A0)" }} />
          <div
            style={{
              fontFamily: "Poppins",
              fontWeight: 700,
              fontSize: 25,
              letterSpacing: 9,
              paddingLeft: 9,
              textTransform: "uppercase",
              color: "#FFE2A0",
              textShadow: "0 2px 10px rgba(0,0,0,0.75)",
            }}
          >
            Parole du Salaf
          </div>
          <div style={{ width: 110, height: 2, background: "linear-gradient(270deg, rgba(255,226,160,0), #FFE2A0)" }} />
        </div>
        {/* Séparateur sous le nom : filet, losange, filet */}
        <div
          style={{
            position: "absolute",
            top: 122,
            width: "100%",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 18,
            opacity: interpolate(sec, [efface - 0.3, efface + 0.3], [1, 0], CLAMP),
          }}
        >
          <div style={{ width: 220, height: 2, background: "linear-gradient(90deg, rgba(255,226,160,0), #FFE2A0)" }} />
          <div style={{ width: 14, height: 14, transform: "rotate(45deg)", border: "2px solid #FFE2A0" }} />
          <div style={{ width: 220, height: 2, background: "linear-gradient(270deg, rgba(255,226,160,0), #FFE2A0)" }} />
        </div>
        {/* A. le texte mot par mot (tout le reel, jusqu'au coup de vent) */}
        <div style={{ position: "relative", opacity: envol ? 0 : 1 }}>{contenu}</div>
        {/* B. le même texte en lettres détachées, qui s'envolent une à une */}
        {monte ? <div style={{ position: "absolute", inset: 0, opacity: envol ? 1 : 0 }}>{enLettres}</div> : null}
        {/* C. le voile de sable, très léger, sur la seule zone du texte */}
        {souffle ? (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: -110,
              bottom: -90,
              overflow: "hidden",
              WebkitMaskImage: vertical,
              maskImage: vertical,
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                opacity: 0.4 * Math.sin(Math.PI * b),
                WebkitMaskImage: masqueVoile,
                maskImage: masqueVoile,
              }}
            >
              <AbsoluteFill style={{ background: "rgba(206,118,18,0.5)" }} />
              <Voile vitesse={1400} derive={40} tuile={1500} opacity={0.7} blend="screen" />
            </div>
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

// ── Signature du compte : en bas pendant la lecture ; elle vient au centre une
//    fois la parole emportée, puis s'efface avant la dernière image ─────────
const Signature: React.FC<{ efface: number; fin: number }> = ({ efface, fin }) => {
  const sec = useSec();
  const m = douceur(interpolate(sec, [efface + 0.8, efface + 1.5], [0, 1], CLAMP));
  const sortie = interpolate(sec, [fin - 0.85, fin - 0.35], [0, 1], CLAMP); // s'efface avant la boucle
  const opacity = interpolate(sec, [1.6, 2.2], [0, 1], CLAMP) * (1 - sortie);
  return (
    <div
      style={{
        position: "absolute",
        top: lerp(1470, 745, m),
        width: "100%",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        gap: 20,
        opacity,
        transform: `scale(${lerp(1, 1.25, m)})`,
        filter: m > 0 ? `drop-shadow(0 0 ${22 * m}px rgba(255,190,70,${0.75 * m}))` : undefined,
      }}
    >
      <div style={{ width: 46, height: 2, background: "#FFD98A" }} />
      <span
        style={{
          fontFamily: "Poppins",
          fontWeight: 700,
          fontSize: 27,
          letterSpacing: 5,
          paddingLeft: 5,
          textTransform: "uppercase",
          color: "#FFD98A",
          textShadow: "0 2px 10px rgba(0,0,0,0.8)",
        }}
      >
        Un Jour Un Salaf
      </span>
      <div style={{ width: 46, height: 2, background: "#FFD98A" }} />
    </div>
  );
};

// ── Appel au partage : sous la signature, une fois la parole emportée ───────
const AppelPartage: React.FC<{ efface: number; fin: number }> = ({ efface, fin }) => {
  const sec = useSec();
  const entree = douceur(interpolate(sec, [efface + 1.1, efface + 1.6], [0, 1], CLAMP));
  const sortie = interpolate(sec, [fin - 0.85, fin - 0.35], [0, 1], CLAMP); // même sortie que la signature
  const ligne: React.CSSProperties = {
    fontFamily: "SalafAmiri",
    color: "#FFF36B",
    textShadow: outline(2.6, "0 0 24px rgba(40,14,0,0.9), 0 5px 14px rgba(0,0,0,0.75)"),
  };
  return (
    <div
      style={{
        position: "absolute",
        top: 300, // au-dessus des personnages (le haut du chargement du chameau est vers y = 830)
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        opacity: entree * (1 - sortie),
        transform: `translateY(${lerp(30, 0, entree)}px)`,
      }}
    >
      <div
        style={{
          width: 170,
          height: 170,
          borderRadius: "50%",
          border: "2px solid #FFD98A",
          background: "rgba(26,10,0,0.35)",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          marginBottom: 44,
        }}
      >
        <svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="#FFD98A"
             strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
          <path d="M22 3 9.2 10.1" />
          <path d="M22 3 15 21l-5.8-10.9L2 7.3Z" />
        </svg>
      </div>
      <div style={{ ...ligne, fontSize: 84, lineHeight: 1.2 }}>Envoie ce rappel</div>
      <div style={{ ...ligne, fontSize: 50, lineHeight: 1.4, opacity: 0.9 }}>à quelqu'un qui en a besoin</div>
    </div>
  );
};

export const SalafReel: React.FC<Props> = (props) => {
  useFonts();
  const { fps } = useVideoConfig();
  const dit = LEAD + props.quoteEnd;
  const efface = dit + PAUSE; //             la rafale emporte la parole
  const fin = LEAD + props.quoteEnd + TAIL; // durée totale (s)
  const f = (s: number) => Math.round(s * fps);
  // Vent : UNE petite vague, douce, centrée sur le passage de la bourrasque.
  // Elle est retombée à zéro avant la dernière image (la boucle repart dans le calme).
  const enveloppe = (s: number) => bosse(s, efface - 0.9, efface + 0.7, efface + 2.9);
  const rafale = (frame: number) => 0.38 * enveloppe(frame / fps);
  // Vent de fond : continu, il enfle légèrement avec les rafales.
  const ambiance = (frame: number) => 0.2 + 0.12 * enveloppe(frame / fps);

  return (
    // Image plein écran, sans cadre de couleur.
    <AbsoluteFill style={{ background: "#000" }}>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
          <Paysage images={dureeSalaf(props.quoteEnd, fps)} />
          <Vignette />
          <Rayons />
          <Lumiere />
          <Voile vitesse={150} derive={14} tuile={2200} opacity={0.2} blend="screen" />
          <Sable />
          {/* Textes légèrement dézoomés (Instagram rogne les bords selon l'écran) ;
              le décor, lui, garde son cadrage plein écran. */}
          <div style={{ position: "absolute", inset: 0, transform: "scale(0.85)", transformOrigin: "50% 36%" }}>
            <Texte {...props} efface={efface} />
            <Signature efface={efface} fin={fin} />
            <AppelPartage efface={efface} fin={fin} />
          </div>
          {/* tout ce qui suit passe DEVANT le texte */}
          <Voile vitesse={420} derive={30} tuile={2800} opacity={0.11} blend="screen" decal={700} />
          <SableDevant />
        </div>
      </div>
      <Sequence from={f(LEAD)}>
        <Audio src={staticFile(props.voice)} />
      </Sequence>
      <Audio src={staticFile(props.ambience)} volume={ambiance} />
      <Audio src={staticFile("salaf/rafale.mp3")} loop volume={rafale} />
    </AbsoluteFill>
  );
};

/** Couverture du reel : image fixe où toute la parole est formée (à passer en `cover_url`). */
export const SalafCouverture: React.FC<Props> = (props) => {
  const { fps } = useVideoConfig();
  return (
    <TempsFige.Provider value={imageCouverture(props.quoteEnd, fps) / fps}>
      <SalafReel {...props} />
    </TempsFige.Provider>
  );
};
