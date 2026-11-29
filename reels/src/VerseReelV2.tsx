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
import { useAudioData, visualizeAudio } from "@remotion/media-utils";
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
//  - une seule famille à empattements (Amiri, latin + arabe) pour le titre et la
//    traduction, Poppins réservé aux petites capitales ;
//  - taille du verset choisie selon sa longueur, puis ajustement automatique ;
//  - fine barre de progression calée sur la récitation.

// Zone sûre : Instagram recouvre le haut (≈ 250 px) et le bas (≈ 380 px).
const ZONE_HAUT = 250;
const ZONE_BAS = 1540;
const HAUTEUR_UTILE = ZONE_BAS - ZONE_HAUT;
const MARGE = 92;

// Taille du texte selon la longueur du verset (caractères, harakāt comprises)
const tailles = (n: number) =>
  n <= 90
    ? { verset: 94, trad: 43 }
    : n <= 170
    ? { verset: 82, trad: 40 }
    : n <= 270
    ? { verset: 68, trad: 36 }
    : { verset: 56, trad: 32 };

// Étoile à huit branches (deux carrés croisés) : ornement géométrique sobre
const Etoile: React.FC<{ taille: number; couleur: string }> = ({ taille, couleur }) => (
  <svg width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke={couleur} strokeWidth="1.3">
    <rect x="5" y="5" width="14" height="14" />
    <rect x="5" y="5" width="14" height="14" transform="rotate(45 12 12)" />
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
  const progression = interpolate(frame, [0, finRecitation], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sortie = interpolate(frame, [durationInFrames - fps, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Petit égaliseur calé sur la voix du récitateur
  const donneesAudio = useAudioData(staticFile(audio));
  const spectre = donneesAudio
    ? visualizeAudio({ fps, frame, audioData: donneesAudio, numberOfSamples: 16 })
    : null;
  const barres = [1, 2, 3, 4, 5].map((i) =>
    spectre && frame < finRecitation ? Math.min(1, Math.sqrt(spectre[i]) * 2.2) : 0
  );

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
          filter: clair ? "none" : "brightness(1.05) saturate(1.08) contrast(1.05)",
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
            : "blur(13px) brightness(0.66) saturate(1.12)",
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
            transform: `scale(${fit * interpolate(pose, [0, 1], [1.025, 1])})`,
            transformOrigin: "center center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
          }}
        >
          {/* Sur-titre entre deux filets */}
          <div style={{ display: "flex", alignItems: "center", gap: 22, marginBottom: 18 }}>
            <div style={{ width: 90 * trait, height: 2, background: c.accent }} />
            <div
              style={{
                fontFamily: "Poppins, sans-serif",
                fontWeight: 700,
                fontSize: 23,
                letterSpacing: 9,
                textTransform: "uppercase",
                color: c.accent,
                textShadow: ombreTexte,
                paddingLeft: 9,
              }}
            >
              Verset du jour
            </div>
            <div style={{ width: 90 * trait, height: 2, background: c.accent }} />
          </div>

          {/* Thème */}
          <div
            style={{
              fontFamily: "SalafAmiri, serif",
              fontSize: 76,
              lineHeight: 1.15,
              color: c.trans,
              textShadow: ombreTexte,
              marginBottom: 54,
            }}
          >
            {THEME_TITRE[theme]}
          </div>

          {/* Verset */}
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
            <span style={{ color: c.accent }}>{"﴿\u00A0"}</span>
            {verse_ar}
            <span style={{ color: c.accent }}>{"\u00A0﴾"}</span>
          </div>

          {/* Sourate + référence, entre deux filets et une étoile */}
          <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 44 }}>
            <div style={{ width: 70, height: 1.5, background: `${c.accent}99` }} />
            <Etoile taille={36} couleur={c.accent} />
            <div
              dir="rtl"
              style={{
                fontFamily: "QuranKFGQPC, serif",
                fontSize: 40,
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
                fontSize: 26,
                letterSpacing: 2,
                color: c.accent,
                textShadow: ombreTexte,
              }}
            >
              {ref}
            </div>
            <Etoile taille={36} couleur={c.accent} />
            <div style={{ width: 70, height: 1.5, background: `${c.accent}99` }} />
          </div>

          {/* Traduction du sens */}
          <div
            style={{
              fontFamily: "Poppins, sans-serif",
              fontWeight: 700,
              fontSize: 19,
              letterSpacing: 6,
              textTransform: "uppercase",
              color: c.sub,
              textShadow: ombreTexte,
              marginBottom: 18,
            }}
          >
            Traduction du sens
          </div>
          <div
            style={{
              fontFamily: "SalafAmiri, serif",
              fontSize: t.trad,
              lineHeight: 1.5,
              color: c.trans,
              textShadow: ombreTexte,
              maxWidth: 840,
            }}
          >
            {translation}
          </div>

          {/* Crédits + égaliseur */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 16,
              marginTop: 50,
              fontFamily: "SalafAmiri, serif",
              fontSize: 25,
              color: c.sub,
              textShadow: ombreTexte,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 4, height: 26 }}>
              {barres.map((v, i) => (
                <div
                  key={i}
                  style={{ width: 4, height: 5 + v * 21, borderRadius: 2, background: c.accent }}
                />
              ))}
            </div>
            <div>Récitation : Mishary al-ʿAfāsī · Traduction : Hamidullah</div>
          </div>
        </div>
      </div>

      {/* Barre de progression de la récitation, au bas de la zone sûre */}
      <div
        style={{
          position: "absolute",
          top: ZONE_BAS + 26,
          left: MARGE + 150,
          width: 1080 - 2 * (MARGE + 150),
          height: 4,
          borderRadius: 2,
          background: `${c.accent}40`,
          opacity: interpolate(cta, [0, 1], [1, 0]),
        }}
      >
        <div
          style={{
            width: `${progression * 100}%`,
            height: "100%",
            borderRadius: 2,
            background: c.accent,
          }}
        />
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
