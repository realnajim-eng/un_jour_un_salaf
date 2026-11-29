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

// Temps ajouté après la fin de la récitation : l'appel au partage s'affiche
// pendant cette queue, puis fondu au noir sur la dernière seconde.
// (Root.tsx calcule la durée totale = récitation + QUEUE_SECONDES.)
export const QUEUE_SECONDES = 3.5;

export const verseSchema = z.object({
  theme: z.enum([
    "paradis", "enfer", "temps", "tawhid", "jugement", "coran", "patience",
    "rahma", "tawba", "shukr", "tawakkul", "birr", "tafakkur",
    "mort", "taqwa", "faraj", "rappel",
  ]),
  verse_ar: z.string(),
  translation: z.string(),
  surah_ar: z.string(),
  ref: z.string(),
  audio: z.string(),
});

// Palettes sobres par thème (contenu sacré — rien de criard)
export const PALETTES = {
  paradis: {
    bg: "linear-gradient(160deg, #0b2a22 0%, #14503f 55%, #0b2a22 100%)",
    arabic: "#f7eecb",
    accent: "#d9b65c",
    sub: "#bfe3d2",
    trans: "#eef5f0",
  },
  enfer: {
    bg: "linear-gradient(160deg, #1a0808 0%, #5a1f1a 55%, #1a0808 100%)",
    arabic: "#f9ecdf",
    accent: "#e0a35a",
    sub: "#e3b6a8",
    trans: "#f6ebe4",
  },
  // Temps : sablier — sable doré sur fond sombre sobre
  temps: {
    bg: "linear-gradient(160deg, #14110a 0%, #2a2113 55%, #14110a 100%)",
    arabic: "#f6ecd2",
    accent: "#cda85a",
    sub: "#d8c9a3",
    trans: "#f2ece0",
  },
  // Tawḥīd : cosmos — voûte étoilée, bleu profond, or sobre
  tawhid: {
    bg: "linear-gradient(160deg, #05060f 0%, #0c1430 55%, #05060f 100%)",
    arabic: "#f4f1e4",
    accent: "#d6bd6e",
    sub: "#aebfdf",
    trans: "#eef1f8",
  },
  // Jugement : balance — image blanche conservée, écriture NOIRE pour ressortir
  jugement: {
    bg: "linear-gradient(160deg, #e9e9ea 0%, #f4f4f5 55%, #e9e9ea 100%)",
    arabic: "#141414",
    accent: "#7a5d22",
    sub: "#4a4a4a",
    trans: "#1c1c1c",
  },
  // Coran : le Livre d'Allah — muṣḥaf relié, parchemin & or sur fond sombre chaud
  coran: {
    bg: "linear-gradient(160deg, #120d07 0%, #2c2012 55%, #120d07 100%)",
    arabic: "#f6ecd2",
    accent: "#cda85a",
    sub: "#d8c9a3",
    trans: "#f2ece0",
  },
  // Patience : aube brumeuse sur les montagnes — bleu froid du petit matin,
  // or doux du jour qui se lève (l'aube après la nuit, fruit du ṣabr)
  patience: {
    bg: "linear-gradient(160deg, #0a0f16 0%, #1a2733 55%, #0a0f16 100%)",
    arabic: "#f3efe2",
    accent: "#d8c081",
    sub: "#b9cad6",
    trans: "#eef3f6",
  },
  // Miséricorde : douceur chaude, vert-or apaisant
  rahma: {
    bg: "linear-gradient(160deg, #0b1a12 0%, #16352a 55%, #0b1a12 100%)",
    arabic: "#f7eecb", accent: "#d9b65c", sub: "#cfe3d2", trans: "#eef5f0",
  },
  // Repentir : aube qui se lève, orangé doux sur bleu nuit
  tawba: {
    bg: "linear-gradient(160deg, #120c0a 0%, #33231a 55%, #120c0a 100%)",
    arabic: "#f6ecda", accent: "#e0b15a", sub: "#d8c7b0", trans: "#f3ece1",
  },
  // Gratitude : champ doré au soleil couchant
  shukr: {
    bg: "linear-gradient(160deg, #14110a 0%, #2c2413 55%, #14110a 100%)",
    arabic: "#f8efd2", accent: "#e0bb5a", sub: "#ddcba0", trans: "#f4efe0",
  },
  // Confiance en Allah : ciel ouvert, bleu & or
  tawakkul: {
    bg: "linear-gradient(160deg, #08101a 0%, #142536 55%, #08101a 100%)",
    arabic: "#f2efe2", accent: "#d6c07e", sub: "#b9cad6", trans: "#eef3f6",
  },
  // Piété filiale : chaleur tendre et douce
  birr: {
    bg: "linear-gradient(160deg, #130f09 0%, #2f2417 55%, #130f09 100%)",
    arabic: "#f5ecd9", accent: "#d8b877", sub: "#d6c3a8", trans: "#f1ebe0",
  },
  // Méditation sur la création : voûte étoilée, bleu profond
  tafakkur: {
    bg: "linear-gradient(160deg, #05060f 0%, #0c1430 55%, #05060f 100%)",
    arabic: "#f1eee2", accent: "#cbb56f", sub: "#aebcd2", trans: "#eef0f6",
  },
  // La mort : sobriété, gris-bleu silencieux
  mort: {
    bg: "linear-gradient(160deg, #0a0c10 0%, #1c2128 55%, #0a0c10 100%)",
    arabic: "#ece9e2", accent: "#c2b18a", sub: "#b6bcc4", trans: "#eef0f2",
  },
  // Crainte d'Allah : montagne, bleu froid & or sobre
  taqwa: {
    bg: "linear-gradient(160deg, #080d12 0%, #18242e 55%, #080d12 100%)",
    arabic: "#f1efe6", accent: "#cdbb86", sub: "#b7c2cc", trans: "#eef2f5",
  },
  // Espoir après l'épreuve : lumière perçant la tempête
  faraj: {
    bg: "linear-gradient(160deg, #0a0f14 0%, #1e2a2a 55%, #0a0f14 100%)",
    arabic: "#f6f0dc", accent: "#e2c06a", sub: "#c8cdb4", trans: "#f2f3ea",
  },
  // Le rappel (dhikr) : lampe chaude dans le recueillement
  rappel: {
    bg: "linear-gradient(160deg, #110d07 0%, #2a2012 55%, #110d07 100%)",
    arabic: "#f5edd6", accent: "#d8bd6e", sub: "#cabfa0", trans: "#f1ece0",
  },
};

// Thèmes à fond clair : texte foncé, ombres légères (pas d'ombre noire)
export const LIGHT_THEME: Record<string, boolean> = { jugement: true };

// Accroche de la 1re seconde : titre du thème, visible dès la première image.
// Repris des accroches de légende (build_reel_caption.py, HOOK) : un simple
// intitulé de thème, jamais une question qui orienterait le sens du verset.
export const THEME_TITRE: Record<string, string> = {
  coran: "Médite la Parole d'Allah",
  tawhid: "L'unicité d'Allah",
  patience: "La patience",
  jugement: "Le Jour du Jugement",
  temps: "Le temps qui passe",
  paradis: "Le Paradis",
  enfer: "L'Enfer",
  rahma: "La miséricorde d'Allah",
  tawba: "Le repentir",
  shukr: "La gratitude",
  tawakkul: "La confiance en Allah",
  birr: "La bonté envers les parents",
  tafakkur: "Méditer sur la création",
  mort: "Le rappel de la mort",
  taqwa: "La crainte pieuse",
  faraj: "Après la difficulté, la délivrance",
  rappel: "Le rappel d'Allah",
};

// Thèmes dont le fond est une image fixe (zoom lent continu), pas une vidéo.
export const STILL_IMAGE: Record<string, string> = {
  temps: "Sablier.png",
  tawhid: "Cosmos.png",
  jugement: "Balance.png",
  coran: "Quran.jpg",
  patience: "Patience.jpg",
  paradis: "Paradis.jpg",
  enfer: "Enfer.jpg",
  rahma: "Rahma.png",
  tawba: "Tawba.png",
  shukr: "Shukr.png",
  tawakkul: "Tawakkul.png",
  birr: "BirrWalidayn.png",
  tafakkur: "Tafakkur.png",
  mort: "Mawt.png",
  taqwa: "Taqwa.png",
  faraj: "Faraj.png",
  rappel: "Tadhkira.png",
};

export const QuoteReel: React.FC<z.infer<typeof verseSchema>> = ({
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
  const light = LIGHT_THEME[theme];

  // Ombres de texte : marquées (halo noir) sur fond sombre/vidéo pour la
  // lisibilité ; quasi nulles sur fond clair (texte noir sur blanc).
  const shTitle = light
    ? "0 1px 1px rgba(255,255,255,0.6)"
    : "0 2px 12px rgba(0,0,0,0.8), 0 0 4px rgba(0,0,0,0.6)";
  const shVerse = light
    ? "0 1px 2px rgba(255,255,255,0.55)"
    : "0 3px 22px rgba(0,0,0,0.85), 0 0 8px rgba(0,0,0,0.6), 0 1px 2px rgba(0,0,0,0.7)";
  const shTrans = light ? "none" : "0 2px 14px rgba(0,0,0,0.4)";

  const appear = (delay: number) => {
    const s = spring({ frame: frame - delay, fps, config: { damping: 200 } });
    return {
      opacity: interpolate(s, [0, 1], [0, 1]),
      transform: `translateY(${interpolate(s, [0, 1], [30, 0])}px)`,
    };
  };

  // Éléments présents dès la 1re image (accroche) : opacité pleine, simple
  // glissement de mise en place — rien n'est invisible au moment où l'on
  // tombe sur le reel en faisant défiler.
  const present = (delay: number) => {
    const s = spring({ frame: frame - delay, fps, config: { damping: 200 } });
    return { transform: `translateY(${interpolate(s, [0, 1], [14, 0])}px)` };
  };

  // Thèmes à image fixe (temps, tawhid) : zoom lent continu calé sur toute la
  // durée du réel — même principe que le zoom intégré du paradis, mais natif.
  const stillZoom = interpolate(frame, [0, durationInFrames], [1.0, 1.14], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const stillImage = STILL_IMAGE[theme];

  // Ajustement automatique : les versets longs (≈ 1 sur 6) faisaient déborder
  // la carte hors de l'écran (haut et bas coupés). On mesure sa hauteur réelle
  // une fois les polices chargées, puis on la réduit juste assez pour tenir
  // dans la zone utile (1920 − 2 × 80 px de marge). offsetHeight ignore le
  // transform, donc la mesure reste la hauteur naturelle.
  const cardRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [fitHandle] = useState(() => delayRender("Ajustement de la carte du verset"));
  useLayoutEffect(() => {
    const HAUTEUR_UTILE = 1920 - 160;
    void cardRef.current?.offsetHeight; // force la mise en page → lance le chargement des polices
    Promise.all([
      document.fonts.load("80px QuranAmiri"),
      document.fonts.load("italic 39px Poppins"),
    ])
      .then(() => document.fonts.ready)
      .then(() => {
        const h = cardRef.current?.offsetHeight ?? 0;
        setFit(h > HAUTEUR_UTILE ? HAUTEUR_UTILE / h : 1);
        continueRender(fitHandle);
      });
  }, [verse_ar, translation, fitHandle]);

  // Appel au partage : apparaît juste après la fin de la récitation, la carte
  // du verset s'estompe alors (sans disparaître) derrière le message.
  const finRecitation = durationInFrames - Math.round(QUEUE_SECONDES * fps);
  const cta = spring({
    frame: frame - finRecitation - Math.round(0.2 * fps),
    fps,
    config: { damping: 200 },
  });
  const carteOpacite = interpolate(cta, [0, 1], [1, 0.08]);

  // Fondu au noir sur la dernière seconde
  const outro = interpolate(
    frame,
    [durationInFrames - fps, durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ background: "#000", opacity: outro }}>
      <Audio src={staticFile(audio)} />
      {/* Décor de fond : image fixe avec zoom lent continu calé sur toute la durée. */}
      <Img
        src={staticFile(stillImage)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${stillZoom})`,
          transformOrigin: "center center",
          filter:
            theme === "tawhid"
              ? "brightness(1.0) saturate(1.08) contrast(1.05)"
              : theme === "jugement"
              ? // Balance : image laissée dans son état d'origine (blanc lumineux)
                "none"
              : theme === "coran"
              ? // Muṣḥaf relié : on assombrit légèrement pour faire ressortir
                // l'écriture claire posée par-dessus
                "brightness(0.9) saturate(1.05) contrast(1.06)"
              : theme === "patience"
              ? // Aube brumeuse : luminosité relevée pour un matin plus clair
                "brightness(1.18) saturate(1.06) contrast(1.03)"
              : theme === "paradis"
              ? // Vallée verdoyante : déjà lumineuse, on rehausse à peine
                "brightness(1.06) saturate(1.1) contrast(1.04)"
              : theme === "enfer"
              ? // Vallée de lave : on garde l'obscurité dramatique, braises saturées
                "brightness(1.02) saturate(1.12) contrast(1.06)"
              : // Nouveaux thèmes à fond photo : rendu sobre et homogène
                "brightness(1.08) saturate(1.06) contrast(1.04)",
        }}
      />
      {/* Voile pour la lisibilité — léger pour le Paradis (lumineux), plus marqué pour l'Enfer */}
      <AbsoluteFill
        style={{
          background:
            theme === "enfer"
              ? "radial-gradient(125% 85% at 50% 45%, rgba(0,0,0,0.22) 40%, rgba(0,0,0,0.6) 100%)"
              : theme === "temps"
              ? "radial-gradient(135% 95% at 50% 45%, rgba(0,0,0,0.08) 55%, rgba(0,0,0,0.30) 100%)"
              : theme === "tawhid"
              ? "radial-gradient(135% 95% at 50% 45%, rgba(0,0,0,0.18) 45%, rgba(0,0,0,0.5) 100%)"
              : theme === "jugement"
              ? "radial-gradient(135% 95% at 50% 45%, rgba(255,255,255,0.0) 55%, rgba(255,255,255,0.35) 100%)"
              : theme === "coran"
              ? "radial-gradient(135% 95% at 50% 45%, rgba(0,0,0,0.22) 42%, rgba(0,0,0,0.58) 100%)"
              : theme === "patience"
              ? "radial-gradient(135% 95% at 50% 45%, rgba(0,0,0,0.20) 45%, rgba(0,0,0,0.55) 100%)"
              : // Nouveaux thèmes à fond photo : voile lisibilité homogène
                "radial-gradient(135% 95% at 50% 45%, rgba(0,0,0,0.22) 45%, rgba(0,0,0,0.55) 100%)",
        }}
      />
      <Background theme={theme} />

      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          padding: "80px 70px",
          fontFamily: "Poppins, sans-serif",
        }}
      >
       <div
        ref={cardRef}
        style={{
          opacity: carteOpacite,
          transform: `scale(${fit})`,
          transformOrigin: "center center",
          width: "100%",
          maxWidth: 920,
          padding: "70px 60px",
          borderRadius: 44,
          background:
            theme === "enfer"
              ? "rgba(20,8,6,0.46)"
              : theme === "temps"
              ? "rgba(16,13,7,0.44)"
              : theme === "tawhid"
              ? "rgba(7,11,28,0.52)"
              : theme === "jugement"
              ? "rgba(255,255,255,0.42)"
              : theme === "coran"
              ? "rgba(18,13,7,0.50)"
              : theme === "patience"
              ? "rgba(10,15,22,0.48)"
              : // Nouveaux thèmes à fond photo : carte sombre lisible
                "rgba(10,12,18,0.48)",
          backdropFilter: "none",
          WebkitBackdropFilter: "none",
          border: `1px solid ${c.accent}44`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
       >
        {/* Accroche : thème du verset, lisible dès la 1re image */}
        <div style={{ ...present(0), textAlign: "center", marginBottom: 46 }}>
          <div
            style={{
              fontSize: 24,
              letterSpacing: 4,
              textTransform: "uppercase",
              color: c.sub,
              marginBottom: 14,
            }}
          >
            Verset du jour
          </div>
          <div
            style={{
              fontSize: 56,
              fontWeight: 700,
              lineHeight: 1.2,
              color: c.trans,
              textShadow: shTitle,
            }}
          >
            {THEME_TITRE[theme]}
          </div>
        </div>

        {/* Nom de la sourate */}
        <div
          dir="rtl"
          style={{
            ...present(0),
            fontFamily: "QuranKFGQPC, serif",
            fontSize: 44,
            color: c.accent,
            marginBottom: 70,
            textShadow: shTitle,
          }}
        >
          {surah_ar}
        </div>

        {/* Verset arabe entre accolades coraniques ﴿ ﴾ */}
        <div
          dir="rtl"
          style={{
            ...present(2),
            // Amiri Quran (et non KFGQPC) : voir la note dans Root.tsx (U+06DF)
            fontFamily: "QuranAmiri, serif",
            fontSize: 80,
            lineHeight: 2.15,
            color: c.arabic,
            textAlign: "center",
            marginBottom: 70,
            textShadow: shVerse,
          }}
        >
          {/* Espace insécable : la parenthèse reste collée au 1er/dernier mot
              et ne se retrouve jamais seule sur une ligne */}
          <span style={{ color: c.accent }}>{"﴿ "}</span>
          {verse_ar}
          <span style={{ color: c.accent }}>{" ﴾"}</span>
        </div>

        {/* Séparateur */}
        <div style={{ ...appear(6), width: 120, height: 3, background: c.accent, marginBottom: 50 }} />

        {/* Traduction du sens (libellée explicitement) */}
        <div style={{ ...appear(9), textAlign: "center", maxWidth: 880 }}>
          <div
            style={{
              fontSize: 22,
              letterSpacing: 2,
              textTransform: "uppercase",
              color: c.sub,
              marginBottom: 24,
            }}
          >
            Traduction du sens
          </div>
          <div
            style={{
              fontSize: 39,
              fontWeight: 400,
              lineHeight: 1.55,
              color: c.trans,
              fontStyle: "italic",
              textShadow: shTrans,
            }}
          >
            {translation}
          </div>
        </div>

        {/* Référence + source de la traduction */}
        <div style={{ ...appear(14), textAlign: "center", marginTop: 70 }}>
          <div style={{ fontSize: 30, color: c.accent }}>{ref}</div>
          <div style={{ fontSize: 20, color: c.sub, marginTop: 10 }}>
            Récitation : Mishary al-ʿAfāsī · Traduction du sens : Hamidullah
          </div>
        </div>
       </div>
      </AbsoluteFill>

      {/* Appel au partage (fin de reel) : avion en papier + message sobre */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", pointerEvents: "none" }}>
        <div
          style={{
            opacity: cta,
            transform: `translateY(${interpolate(cta, [0, 1], [40, 0])}px)`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "56px 70px",
            maxWidth: 860,
            borderRadius: 44,
            background: "rgba(8,10,16,0.88)",
            border: `1px solid ${c.accent}66`,
            fontFamily: "Poppins, sans-serif",
            fontWeight: 700,
            textAlign: "center",
          }}
        >
          <svg width="120" height="120" viewBox="0 0 24 24" fill="none"
               stroke={c.accent} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
            <path d="M22 3 9.2 10.1" />
            <path d="M22 3 15 21l-5.8-10.9L2 7.3Z" />
          </svg>
          <div style={{ fontSize: 58, lineHeight: 1.3, color: "#fff", marginTop: 36 }}>
            Envoie ce rappel
          </div>
          <div style={{ fontSize: 44, lineHeight: 1.35, color: "rgba(255,255,255,0.85)", marginTop: 12 }}>
            à quelqu'un qui en a besoin
          </div>
          <div style={{ fontSize: 30, color: c.accent, marginTop: 40, letterSpacing: 1 }}>
            Un Jour Un Salaf
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
