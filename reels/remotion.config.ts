import { Config } from "@remotion/cli/config";

// Images intermédiaires en JPEG qualité 95 (80 par défaut) : texte et filets
// plus nets, pour les deux reels (Verse et Salaf), en local comme dans GitHub Actions.
Config.setJpegQuality(95);
