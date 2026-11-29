import { z } from "zod";
import { useLayoutEffect, useRef, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  continueRender,
  delayRender,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Background } from "./Background";
import {
  LIGHT_THEME,
  PALETTES,
  QUEUE_SECONDES,
  STILL_IMAGE,
  THEME_TITRE,
  verseSchema,
} from "./QuoteReel";

// Reel verset — design adopté le 2026-11-29 (composition « Verse »).
// L'ancien design à carte encadrée reste dans QuoteReel.tsx, qui porte aussi
// les palettes, les titres de thème et les fonds partagés.
// Idées directrices :
//  - plus de carte encadrée : le texte repose sur une bande floutée du décor,
//    aux bords fondus (profondeur de champ), le décor reste net en haut et en bas ;
//  - tout le contenu tient dans la zone sûre d'Instagram (rien sous la légende
//    ni sous les boutons, rien de coupé dans la vignette 3:4 de la grille) ;
//  - écran épuré : titre du thème, verset entre deux rosaces, référence,
//    traduction en grand — les crédits (récitateur, traducteur) sont dans la légende ;
//  - taille du verset choisie selon sa longueur, puis ajustement automatique.

// Zone sûre : Instagram recouvre le haut (≈ 250 px) et le bas (≈ 380 px).
const ZONE_HAUT = 250;
const ZONE_BAS = 1540;
const HAUTEUR_UTILE = ZONE_BAS - ZONE_HAUT;
const MARGE = 92;

// Cadre orné : filet doré double, rosaces aux angles, cartouche du titre posé
// à cheval sur le bord haut. Le corps (verset + traduction) vit à l'intérieur.
const CADRE_X = 58;
const CADRE_HAUT = 312;
const CADRE_BAS = 1572;
const BANDEAU_L = 800;
const BANDEAU_H = 124;
// Dézoom léger de tout le contenu (cadre, titre, verset, traduction, appel au
// partage) : Instagram rogne les bords selon l'écran, le contenu respire mieux.
const DEZOOM = 0.85;
const CORPS_HAUT = CADRE_HAUT + BANDEAU_H / 2 + 26;
const CORPS_H = CADRE_BAS - 44 - CORPS_HAUT;

// Contour du cartouche : rectangle aux extrémités en accolade (comme les
// bandeaux de sourate des muṣḥafs)
const cartouche = (l: number, h: number) => {
  const m = h / 2;
  const q = h / 4;
  return (
    `M${m},0 H${l - m} Q${l - q},0 ${l - q},${q} Q${l - q},${m} ${l},${m} ` +
    `Q${l - q},${m} ${l - q},${h - q} Q${l - q},${h} ${l - m},${h} H${m} ` +
    `Q${q},${h} ${q},${h - q} Q${q},${m} 0,${m} Q${q},${m} ${q},${q} Q${q},0 ${m},0 Z`
  );
};

// Taille du titre selon sa longueur : toujours sur une seule ligne dans le cartouche
const tailleTitre = (n: number) => (n <= 14 ? 72 : n <= 22 ? 60 : n <= 28 ? 52 : 46);

// Taille du texte selon la longueur du verset (caractères, harakāt comprises)
const tailles = (n: number) =>
  n <= 90
    ? { verset: 80, trad: 66 }
    : n <= 170
    ? { verset: 70, trad: 58 }
    : n <= 270
    ? { verset: 58, trad: 49 }
    : { verset: 48, trad: 40 };

// Rosace : étoile à huit branches (deux carrés croisés) autour d'un médaillon,
// dessinée en SVG. Elle encadre le verset à la place des accolades ﴿ ﴾ :
// c'est un ornement, pas un caractère — le texte coranique n'est pas touché.
const Rosace: React.FC<{ couleur: string; fond: string; taille?: string | number }> = ({
  couleur,
  fond,
  taille = "0.78em",
}) => (
  <svg
    viewBox="0 0 48 48"
    style={{ width: taille, height: taille, display: "inline-block", verticalAlign: "middle" }}
  >
    <g fill={fond} stroke={couleur} strokeWidth="2.4" strokeLinejoin="round">
      <rect x="9" y="9" width="30" height="30" />
      <rect x="9" y="9" width="30" height="30" transform="rotate(45 24 24)" />
    </g>
    <circle cx="24" cy="24" r="10.5" fill={fond} stroke={couleur} strokeWidth="2" />
    <circle cx="24" cy="24" r="4.2" fill={couleur} />
    {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
      <circle key={a} cx="24" cy="5.2" r="1.7" fill={couleur} transform={`rotate(${a} 24 24)`} />
    ))}
  </svg>
);

export const VerseReelV2: React.FC<z.infer<typeof verseSchema>> = ({
  theme,
  verse_ar,
  translation,
  surah_ar,
  ref,
  audio,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const c = PALETTES[theme];
  const clair = LIGHT_THEME[theme];
  const t = tailles(verse_ar.length);

  const ombreVerset = clair
    ? "0 1px 2px rgba(255,255,255,0.6)"
    : "0 4px 28px rgba(0,0,0,0.75), 0 1px 3px rgba(0,0,0,0.7)";
  const ombreTexte = clair ? "none" : "0 2px 16px rgba(0,0,0,0.65), 0 1px 2px rgba(0,0,0,0.5)";

  // Mise en place : tout est lisible dès la 1re image, le bloc se pose doucement.
  const pose = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 40 });

  const zoom = interpolate(frame, [0, durationInFrames], [1.0, 1.04], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Ajustement automatique à la zone sûre (polices chargées avant la mesure)
  const blocRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [poignee] = useState(() => delayRender("Ajustement du verset (V2)"));
  useLayoutEffect(() => {
    void blocRef.current?.offsetHeight;
    Promise.all([
      document.fonts.load(`${t.verset}px QuranAmiri`),
      document.fonts.load(`${t.trad}px SalafAmiri`),
      document.fonts.load("700 22px Poppins"),
      document.fonts.load("40px QuranKFGQPC"),
    ])
      .then(() => document.fonts.ready)
      .then(() => {
        const h = blocRef.current?.offsetHeight ?? 0;
        setFit(h > CORPS_H ? CORPS_H / h : 1);
        continueRender(poignee);
      });
  }, [verse_ar, translation, poignee, t.verset, t.trad]);

  // Fin de récitation → appel au partage
  const finRecitation = durationInFrames - Math.round(QUEUE_SECONDES * fps);
  const cta = spring({
    frame: frame - finRecitation - Math.round(0.2 * fps),
    fps,
    config: { damping: 200 },
  });
  const sortie = interpolate(frame, [durationInFrames - fps, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Découpage d'affichage du verset : premier mot, milieu, dernier mot
  const iDebut = verse_ar.indexOf(" ");
  const iFin = verse_ar.lastIndexOf(" ");
  const unSeulMot = iDebut === -1 || iDebut === iFin;
  const premier = unSeulMot ? "" : verse_ar.slice(0, iDebut);
  const milieu = unSeulMot ? "" : verse_ar.slice(iDebut, iFin + 1);
  const dernier = unSeulMot ? verse_ar : verse_ar.slice(iFin + 1);
  const fondRosace = clair ? "rgba(255,255,255,0.6)" : "rgba(0,0,0,0.35)";
  const fondOrnement = clair ? "rgba(255,255,255,0.92)" : "rgba(9,11,17,0.9)";
  const titre = THEME_TITRE[theme];
  const temps = frame / fps;
  // Reflet qui traverse le cartouche toutes les 5 secondes
  const reflet = interpolate(temps % 5, [0.6, 1.9], [-0.4, 1.4], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fonduContenu = interpolate(cta, [0, 1], [1, 0]);
  const xG = CADRE_X;
  const xD = 1080 - CADRE_X;
  const bG = (1080 - BANDEAU_L) / 2;
  const bD = bG + BANDEAU_L;
  const image = staticFile(STILL_IMAGE[theme]);
  const masque =
    "linear-gradient(180deg, transparent 6%, #000 20%, #000 80%, transparent 93%)";

  return (
    <AbsoluteFill style={{ background: "#000", opacity: sortie }}>
      <Audio src={staticFile(audio)} />

      {/* Décor net, zoom lent */}
      <Img
        src={image}
        style={{
          position: "absolute",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${zoom})`,
          filter: clair ? "none" : "brightness(1.06) saturate(1.3) contrast(1.06)",
        }}
      />
      {/* Même décor, flouté et assombri, masqué en fondu : la « bande » du texte */}
      <Img
        src={image}
        style={{
          position: "absolute",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${zoom * 1.04})`,
          filter: clair
            ? "blur(9px) brightness(1.04)"
            : "blur(13px) brightness(0.7) saturate(1.4)",
          WebkitMaskImage: masque,
          maskImage: masque,
        }}
      />
      {/* Fond clair (jugement) : voile blanc sur la bande, pour que le dessin du
          décor ne passe pas derrière le verset */}
      {clair ? (
        <AbsoluteFill
          style={{ background: "rgba(255,255,255,0.62)", WebkitMaskImage: masque, maskImage: masque }}
        />
      ) : null}
      {/* Vignette : assoit le haut et le bas (là où Instagram pose son interface) */}
      <AbsoluteFill
        style={{
          background: clair
            ? "linear-gradient(180deg, rgba(255,255,255,0.25) 0%, rgba(255,255,255,0) 22%, rgba(255,255,255,0) 78%, rgba(255,255,255,0.35) 100%)"
            : "linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.10) 22%, rgba(0,0,0,0.10) 74%, rgba(0,0,0,0.72) 100%)",
        }}
      />
      <Background theme={theme} />

      {/* Lavis de couleur du thème, en haut et en bas : réveille le décor */}
      {clair ? null : (
        <AbsoluteFill
          style={{
            background: `linear-gradient(180deg, ${c.accent}66 0%, transparent 30%, transparent 68%, ${c.accent}55 100%)`,
            mixBlendMode: "overlay",
          }}
        />
      )}

      {/* Tout le contenu, légèrement dézoomé autour du centre du cadre */}
      <AbsoluteFill style={{ transform: `scale(${DEZOOM})`, transformOrigin: "50% 49%" }}>
      {/* Halo doré derrière le verset */}
      {clair ? null : (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: CORPS_HAUT - 60,
            width: "100%",
            height: 820,
            background: `radial-gradient(ellipse 58% 46% at 50% 42%, ${c.accent}30, transparent 72%)`,
            opacity: 0.75 + 0.25 * Math.sin(temps * 0.9),
          }}
        />
      )}

      {/* Cadre : double filet doré, ouvert en haut pour le cartouche */}
      <svg width="1080" height="1920" style={{ position: "absolute", left: 0, top: 0 }}>
        <path
          d={`M${bG + 30},${CADRE_HAUT} H${xG} V${CADRE_BAS} H${xD} V${CADRE_HAUT} H${bD - 30}`}
          fill="none"
          stroke={c.accent}
          strokeWidth="3"
        />
        <path
          d={`M${bG + 30},${CADRE_HAUT + 14} H${xG + 14} V${CADRE_BAS - 14} H${xD - 14} V${CADRE_HAUT + 14} H${bD - 30}`}
          fill="none"
          stroke={c.accent}
          strokeOpacity="0.55"
          strokeWidth="1.2"
        />
      </svg>
      {/* Rosaces aux quatre angles, en rotation très lente */}
      {[
        [xG, CADRE_HAUT],
        [xD, CADRE_HAUT],
        [xG, CADRE_BAS],
        [xD, CADRE_BAS],
      ].map(([x, y], i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: x - 39,
            top: y - 39,
            width: 78,
            height: 78,
            transform: `rotate(${temps * (i % 2 ? -5 : 5)}deg)`,
            lineHeight: 0,
          }}
        >
          <Rosace couleur={c.accent} fond={fondOrnement} taille={78} />
        </div>
      ))}

      {/* Cartouche du titre, à cheval sur le bord haut du cadre */}
      <div
        style={{
          position: "absolute",
          left: bG,
          top: CADRE_HAUT - BANDEAU_H / 2,
          width: BANDEAU_L,
          height: BANDEAU_H,
          // Le titre reste affiché pendant l'appel au partage (seul le corps s'efface)
          transform: `scale(${interpolate(pose, [0, 1], [1.03, 1])})`,
        }}
      >
        <svg width={BANDEAU_L} height={BANDEAU_H} style={{ position: "absolute", overflow: "visible" }}>
          <defs>
            <clipPath id="decoupeCartouche">
              <path d={cartouche(BANDEAU_L, BANDEAU_H)} />
            </clipPath>
            <linearGradient
              id="reflet"
              gradientUnits="userSpaceOnUse"
              x1={reflet * BANDEAU_L - 130}
              y1="0"
              x2={reflet * BANDEAU_L + 130}
              y2={BANDEAU_H}
            >
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.5" stopColor="#fff" stopOpacity={clair ? 0 : 0.28} />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="fondCartouche" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={clair ? "#ffffff" : "#1b1f2b"} stopOpacity="0.94" />
              <stop offset="1" stopColor={clair ? "#f3efe4" : "#07090e"} stopOpacity="0.94" />
            </linearGradient>
          </defs>
          <path d={cartouche(BANDEAU_L, BANDEAU_H)} fill="url(#fondCartouche)" stroke={c.accent} strokeWidth="3" />
          <g transform={`translate(${BANDEAU_L * 0.02} ${BANDEAU_H * 0.09}) scale(0.96 0.82)`}>
            <path d={cartouche(BANDEAU_L, BANDEAU_H)} fill="none" stroke={c.accent} strokeOpacity="0.55" strokeWidth="1.3" />
          </g>
          <rect width={BANDEAU_L} height={BANDEAU_H} fill="url(#reflet)" clipPath="url(#decoupeCartouche)" />
        </svg>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            fontFamily: "SalafAmiri, serif",
            fontSize: tailleTitre(titre.length),
            whiteSpace: "nowrap",
            paddingBottom: 6,
            ...(clair
              ? { color: c.accent }
              : {
                  // Or en dégradé (clair en haut, doré en bas)
                  backgroundImage: `linear-gradient(180deg, #fff6d6 10%, ${c.accent} 70%)`,
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  color: "transparent",
                }),
          }}
        >
          {titre}
        </div>
      </div>

      {/* Corps : verset, référence, traduction — centré dans le cadre */}
      <div
        style={{
          position: "absolute",
          top: CORPS_HAUT,
          left: 0,
          width: "100%",
          height: CORPS_H,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          opacity: fonduContenu,
        }}
      >
        <div
          ref={blocRef}
          style={{
            width: 1080 - 2 * MARGE,
            transform: `scale(${fit * interpolate(pose, [0, 1], [1.025, 1])})`,
            transformOrigin: "center center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
          }}
        >
          {/* Verset entre deux rosaces */}
          <div
            dir="rtl"
            style={{
              fontFamily: "QuranAmiri, serif",
              fontSize: t.verset,
              lineHeight: 2.05,
              color: c.arabic,
              textShadow: ombreVerset,
              marginBottom: 34,
            }}
          >
            {/* Chaque rosace est liée au premier / dernier mot (insécable) :
                elle ne se retrouve jamais seule sur une ligne. Le texte du
                verset est rendu tel quel, seulement découpé aux espaces. */}
            <span style={{ whiteSpace: "nowrap" }}>
              <Rosace couleur={c.accent} fond={fondRosace} />
              {"\u00A0"}
              {premier}
            </span>
            {milieu}
            <span style={{ whiteSpace: "nowrap" }}>
              {dernier}
              {"\u00A0"}
              <Rosace couleur={c.accent} fond={fondRosace} />
            </span>
          </div>

          {/* Sourate + référence, dans une pastille dorée entre deux filets */}
          <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 48, width: "100%" }}>
            <div style={{ flex: 1, height: 2, background: `linear-gradient(90deg, transparent, ${c.accent})` }} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 18,
                padding: "6px 34px 8px",
                borderRadius: 999,
                border: `2px solid ${c.accent}`,
                background: clair ? "rgba(255,255,255,0.7)" : "rgba(9,11,17,0.55)",
              }}
            >
              <div dir="rtl" style={{ fontFamily: "QuranKFGQPC, serif", fontSize: 42, color: c.accent }}>
                {surah_ar}
              </div>
              <div
                style={{
                  fontFamily: "Poppins, sans-serif",
                  fontWeight: 700,
                  fontSize: 28,
                  letterSpacing: 2,
                  color: c.accent,
                }}
              >
                {ref}
              </div>
            </div>
            <div style={{ flex: 1, height: 2, background: `linear-gradient(270deg, transparent, ${c.accent})` }} />
          </div>

          {/* Traduction du sens (les crédits sont dans la légende du reel) */}
          <div
            style={{
              fontFamily: "SalafAmiri, serif",
              fontSize: t.trad,
              lineHeight: 1.45,
              color: c.trans,
              textShadow: ombreTexte,
            }}
          >
            {translation}
          </div>
        </div>
      </div>

      {/* Appel au partage — même typographie, sans encadré */}
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          opacity: cta,
          transform: `translateY(${interpolate(cta, [0, 1], [30, 0])}px)`,
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 170,
            height: 170,
            borderRadius: "50%",
            border: `2px solid ${c.accent}`,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            marginBottom: 46,
          }}
        >
          <svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke={c.accent}
               strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
            <path d="M22 3 9.2 10.1" />
            <path d="M22 3 15 21l-5.8-10.9L2 7.3Z" />
          </svg>
        </div>
        <div style={{ fontFamily: "SalafAmiri, serif", fontSize: 84, lineHeight: 1.2, color: c.trans, textShadow: ombreTexte }}>
          Envoie ce rappel
        </div>
        <div style={{ fontFamily: "SalafAmiri, serif", fontSize: 50, lineHeight: 1.4, color: c.trans, opacity: 0.88, textShadow: ombreTexte }}>
          à quelqu'un qui en a besoin
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginTop: 50 }}>
          <div style={{ width: 60, height: 1.5, background: c.accent }} />
          <div
            style={{
              fontFamily: "Poppins, sans-serif",
              fontWeight: 700,
              fontSize: 24,
              letterSpacing: 8,
              textTransform: "uppercase",
              color: c.accent,
              paddingLeft: 8,
              textShadow: ombreTexte,
            }}
          >
            Un Jour Un Salaf
          </div>
          <div style={{ width: 60, height: 1.5, background: c.accent }} />
        </div>
      </AbsoluteFill>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
