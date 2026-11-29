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
const Rosace: React.FC<{ couleur: string; fond: string }> = ({ couleur, fond }) => (
  <svg
    viewBox="0 0 48 48"
    style={{ width: "0.78em", height: "0.78em", display: "inline-block", verticalAlign: "middle" }}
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
  const trait = interpolate(pose, [0, 1], [0.35, 1]);

  const zoom = interpolate(frame, [0, durationInFrames], [1.0, 1.14], {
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
        setFit(h > HAUTEUR_UTILE ? HAUTEUR_UTILE / h : 1);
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

      {/* Contenu, centré dans la zone sûre */}
      <div
        style={{
          position: "absolute",
          top: ZONE_HAUT,
          left: 0,
          width: "100%",
          height: HAUTEUR_UTILE,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          opacity: interpolate(cta, [0, 1], [1, 0]),
        }}
      >
        <div
          ref={blocRef}
          style={{
            width: 1080 - 2 * MARGE,
            minHeight: HAUTEUR_UTILE,
            transform: `scale(${fit * interpolate(pose, [0, 1], [1.025, 1])})`,
            transformOrigin: "center center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
          }}
        >
          {/* Thème, en haut de la zone sûre, entre deux filets dorés */}
          <div style={{ display: "flex", alignItems: "center", gap: 28, width: "100%" }}>
            <div
              style={{
                flex: 1,
                height: 2.5,
                background: `linear-gradient(90deg, transparent, ${c.accent})`,
                opacity: trait,
              }}
            />
            <div
              style={{
                fontFamily: "SalafAmiri, serif",
                fontSize: 80,
                lineHeight: 1.15,
                maxWidth: 680,
                ...(clair
                  ? { color: c.accent }
                  : {
                      // Or en dégradé (clair en haut, doré en bas)
                      backgroundImage: `linear-gradient(180deg, #fff6d6 0%, ${c.accent} 62%)`,
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      color: "transparent",
                      filter: "drop-shadow(0 3px 10px rgba(0,0,0,0.7))",
                    }),
              }}
            >
              {THEME_TITRE[theme]}
            </div>
            <div
              style={{
                flex: 1,
                height: 2.5,
                background: `linear-gradient(270deg, transparent, ${c.accent})`,
                opacity: trait,
              }}
            />
          </div>

          {/* Verset + référence + traduction, centrés dans l'espace restant */}
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
              padding: "40px 0 10px",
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
                marginBottom: 30,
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

            {/* Sourate + référence */}
            <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 46 }}>
              <div style={{ width: 60, height: 2, background: `${c.accent}aa` }} />
              <div
                dir="rtl"
                style={{
                  fontFamily: "QuranKFGQPC, serif",
                  fontSize: 42,
                  color: c.accent,
                  textShadow: ombreTexte,
                }}
              >
                {surah_ar}
              </div>
              <div
                style={{
                  fontFamily: "Poppins, sans-serif",
                  fontWeight: 700,
                  fontSize: 28,
                  letterSpacing: 2,
                  color: c.accent,
                  textShadow: ombreTexte,
                }}
              >
                {ref}
              </div>
              <div style={{ width: 60, height: 2, background: `${c.accent}aa` }} />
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
  );
};
