import { Composition, Still, staticFile } from "remotion";
import { getAudioDurationInSeconds } from "@remotion/media-utils";
import { QUEUE_SECONDES, verseSchema } from "./QuoteReel";
import { VerseReelV2 } from "./VerseReelV2";
import { SalafCouverture, SalafReel, dureeSalaf, salafSchema } from "./SalafReel";
import verses from "../public/verses.json";

const FPS = 30;

// Polices : KFGQPC (mushaf de Médine, arabe) + Poppins (latin)
const fontCss = `
@font-face {
  font-family: 'QuranKFGQPC';
  src: url('${staticFile("fonts/UthmanicHafs.woff2")}') format('woff2');
  font-weight: normal;
}
/* Amiri Quran pour le TEXTE du verset : le texte d'alquran.cloud (Tanzil, Unicode
   standard) contient U+06DF (petit zéro arrondi), que KFGQPC affiche avec un
   cercle en pointillés parasite (101 versets sur 248). Amiri Quran le rend
   correctement, sans toucher au texte. */
@font-face {
  font-family: 'QuranAmiri';
  src: url('${staticFile("fonts/AmiriQuran.ttf")}') format('truetype');
  font-weight: normal;
}
@font-face {
  font-family: 'Poppins';
  src: url('${staticFile("fonts/Poppins-Bold.ttf")}') format('truetype');
  font-weight: 700;
}
@font-face {
  font-family: 'SalafSerif';
  src: url('${staticFile("fonts/DejaVuSerif-BoldItalic.ttf")}') format('truetype');
}
@font-face {
  font-family: 'SalafAmiri';
  src: url('${staticFile("fonts/Amiri-Regular.ttf")}') format('truetype');
}
`;

if (typeof document !== "undefined") {
  const style = document.createElement("style");
  style.innerHTML = fontCss;
  document.head.appendChild(style);
}

type Verse = {
  theme:
    | "paradis" | "enfer" | "temps" | "tawhid" | "jugement" | "coran" | "patience"
    | "rahma" | "tawba" | "shukr" | "tawakkul" | "birr" | "tafakkur"
    | "mort" | "taqwa" | "faraj" | "rappel";
  verse_ar: string;
  translation: string;
  surah_ar: string;
  ref: string;
  audio: string;
};

const sample = verses[0] as Verse;

// Exemple pour le studio Remotion (le vrai contenu vient de salaf_props.json)
const salafDefaut = {
  name: "Ali ibn Abi Talib",
  generation: "sahabi",
  honorific: "",
  quote: "Si tu as le pouvoir sur ton ennemi, fais du pardon envers lui la reconnaissance de ce pouvoir.",
  book: "Al-Mujtana d'Ibn Durayd (p. 20)",
  voice: "salaf/tts/voix.mp3",
  ambience: "salaf/vent.mp3",
  quoteStart: 3,
  quoteEnd: 9,
  wordTimes: [] as number[][],
  nameTimes: [] as number[],
  honorificTimes: [] as number[],
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
    <Composition
      id="Verse"
      component={VerseReelV2}
      fps={FPS}
      width={1080}
      height={1920}
      schema={verseSchema}
      defaultProps={{
        theme: sample.theme,
        verse_ar: sample.verse_ar,
        translation: sample.translation,
        surah_ar: sample.surah_ar,
        ref: sample.ref,
        audio: sample.audio,
      }}
      // Durée = longueur de la récitation + QUEUE_SECONDES (appel au partage + fondu sortant).
      // Tous les thèmes utilisent désormais un fond image fixe (zoom lent continu).
      calculateMetadata={async ({ props }) => {
        const dur = await getAudioDurationInSeconds(staticFile(props.audio));
        const durationInFrames = Math.ceil((dur + QUEUE_SECONDES) * FPS);
        return { durationInFrames };
      }}
    />
    {/* Reel « parole du Salaf » : image du post animée + voix (props : salaf_props.json) */}
    <Composition
      id="Salaf"
      component={SalafReel}
      fps={FPS}
      width={1080}
      height={1920}
      schema={salafSchema}
      defaultProps={salafDefaut}
      // Durée = ouverture + lecture + fin (reflet, rafale, signature, mur de sable).
      calculateMetadata={({ props }) => ({
        durationInFrames: dureeSalaf(props.quoteEnd, FPS),
      })}
    />
    {/* Couverture du reel Salaf : image fixe, toute la parole formée */}
    <Still
      id="SalafCouverture"
      component={SalafCouverture}
      width={1080}
      height={1920}
      schema={salafSchema}
      defaultProps={salafDefaut}
    />
    </>
  );
};
