#!/usr/bin/env python3
"""
build_salaf_reel.py — Prépare un reel « parole du Salaf » (PROTOTYPE local).

Reprend une parole AUTHENTIFIÉE de `quotes_salaf.json` (jamais saisie de
mémoire), fait lire la parole par la voix « Mustafa » (ElevenLabs, la même
que dans l'app Tadhakkar), puis écrit `salaf_props.json` pour la composition
Remotion `Salaf` (image actuelle du post, animée, en 9:16).

Usage (depuis reels/) :
    python3 build_salaf_reel.py            # parole du jour (daily_quote.json) ou 1re de la base
    python3 build_salaf_reel.py 143        # parole n°143 de quotes_salaf.json
    node_modules/.bin/remotion render Salaf out/salaf.mp4 --props=salaf_props.json --jpeg-quality=95
    node_modules/.bin/remotion still SalafCouverture out/salaf_couverture.jpg --props=salaf_props.json --jpeg-quality=95
(--jpeg-quality=95 : les images intermédiaires de Remotion sont en JPEG, qualité 80 par défaut.)

Clé ElevenLabs : variable d'environnement ELEVENLABS_KEY (secret GitHub dans
le cloud) ; sinon lue dans le trousseau macOS (`elevenlabs-api-key`), comme
le script de Tadhakkar. Elle n'est jamais écrite sur disque ni affichée.
Sans clé : repli sur la voix « Thomas » de macOS (Mac seulement, minutage estimé).
"""
import base64
import json
import os
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
from generate_image import book_from_source  # même nettoyage de source que le post image

TTS_DIR = os.path.join(HERE, "public", "salaf", "tts")
AMBIANCE = os.path.join(HERE, "public", "salaf", "vent.mp3")
RAFALE = os.path.join(HERE, "public", "salaf", "rafale.mp3")

# Voix « Mustafa » — réglages repris tels quels de Tadhakkar
# (TadhakkariOS/Scripts/generer_adhkar_audio.py, LICENCE-AUDIO.txt).
ELEVEN_VOICE_ID = "1x4qqNd64EByFYOAmcR2"
ELEVEN_MODEL = "eleven_multilingual_v2"
ELEVEN_FORMAT = "mp3_44100_128"
ELEVEN_SETTINGS = {"stability": 0.75, "similarity_boost": 0.85}


# Formule de bénédiction en arabe (avec harakāt), affichée sous le nom ET lue par la voix.
#   رَضِيَ اللَّهُ عَنْهُ  « qu'Allah l'agrée »                (Compagnon)
#   رَضِيَ اللَّهُ عَنْهَا « qu'Allah l'agrée »                (Compagnonne)
#   رَحِمَهُ اللَّهُ       « qu'Allah lui fasse miséricorde »  (Tābiʿī / Atbāʿ)
HONORIFIC_SAHABI = "رَضِيَ اللَّهُ عَنْهُ"
HONORIFIC_SAHABIYYA = "رَضِيَ اللَّهُ عَنْهَا"
HONORIFIC_OTHER = "رَحِمَهُ اللَّهُ"
FEMMES = {"Aisha"}   # seule femme de quotes_salaf.json à ce jour


def formule_arabe(nom, generation):
    if generation == "sahabi":
        return HONORIFIC_SAHABIYYA if nom in FEMMES else HONORIFIC_SAHABI
    return HONORIFIC_OTHER


def cle_elevenlabs():
    cle = os.environ.get("ELEVENLABS_KEY")
    if cle:
        return cle
    try:
        return subprocess.run(
            ["security", "find-generic-password", "-s", "elevenlabs-api-key", "-w"],
            check=True, capture_output=True, text=True,
        ).stdout.strip() or None
    except (FileNotFoundError, subprocess.CalledProcessError):
        return None


def voix_elevenlabs(texte, cle, sortie_mp3):
    """Synthèse + minutage de chaque caractère (endpoint /with-timestamps)."""
    url = (f"https://api.elevenlabs.io/v1/text-to-speech/{ELEVEN_VOICE_ID}"
           f"/with-timestamps?output_format={ELEVEN_FORMAT}")
    body = json.dumps({"text": texte, "model_id": ELEVEN_MODEL,
                       "voice_settings": ELEVEN_SETTINGS}).encode()
    req = urllib.request.Request(url, data=body, headers={
        "xi-api-key": cle, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        rep = json.load(resp)
    brut = sortie_mp3 + ".brut.mp3"
    with open(brut, "wb") as f:
        f.write(base64.b64decode(rep["audio_base64"]))
    # Volume homogène (proche des −14 dB de Tadhakkar), sans toucher au minutage.
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", brut,
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "44100",
                    "-ac", "2", "-b:a", "160k", sortie_mp3], check=True)
    os.remove(brut)
    al = rep["alignment"]
    return al["character_start_times_seconds"], al["character_end_times_seconds"]


def voix_macos(texte, sortie_mp3):
    """Repli hors-ligne (Mac seulement) : pas de minutage des caractères."""
    aiff = sortie_mp3 + ".aiff"
    subprocess.run(["say", "-v", "Thomas", "-r", "168", "-o", aiff, texte], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", aiff,
                    "-ac", "2", "-b:a", "160k", sortie_mp3], check=True)
    os.remove(aiff)
    return None, None


def duree(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nw=1:nk=1", path],
        check=True, capture_output=True, text=True,
    ).stdout.strip()
    return float(out)


def fabriquer_ambiance():
    """Vent synthétique : souffle de fond + souffle de rafale (bruit filtré) — aucune musique."""
    if not os.path.exists(AMBIANCE):
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "lavfi", "-i", "anoisesrc=d=90:c=brown:r=44100:a=0.6",
            "-af", "highpass=f=70,lowpass=f=650,tremolo=f=0.12:d=0.55,volume=0.9",
            "-ac", "2", "-b:a", "128k", AMBIANCE,
        ], check=True)
    if not os.path.exists(RAFALE):
        # Souffle de rafale CONTINU (20 s, grave et doux : rien au-dessus de 1 kHz).
        # La montée et la descente progressives sont faites dans SalafReel.tsx
        # (enveloppe de volume), pas ici.
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "lavfi", "-i", "anoisesrc=d=20:c=pink:r=44100:a=0.9",
            "-af", "highpass=f=110,lowpass=f=1000,lowpass=f=1400,tremolo=f=0.3:d=0.2,"
                   "afade=t=in:d=0.4,afade=t=out:st=19.6:d=0.4,volume=1.6",
            "-ac", "2", "-b:a", "128k", RAFALE,
        ], check=True)


def minutage_mots(texte, debut_parole, mots, starts, ends):
    """Début/fin (s) de chaque mot de la parole, à partir du minutage des caractères."""
    out, pos = [], debut_parole
    for m in mots:
        i = texte.index(m, pos)
        j = i + len(m) - 1
        out.append([round(starts[i], 3), round(ends[j], 3)])
        pos = j + 1
    return out


def choisir_parole(argv):
    db = json.load(open(os.path.join(ROOT, "quotes_salaf.json"), encoding="utf-8"))
    if len(argv) > 1:
        return db[int(argv[1])]
    daily = os.path.join(ROOT, "daily_quote.json")
    if os.path.exists(daily):
        return json.load(open(daily, encoding="utf-8"))
    return db[0]


def main():
    q = choisir_parole(sys.argv)
    os.makedirs(TTS_DIR, exist_ok=True)
    fabriquer_ambiance()

    parole = q["quote"].strip()
    honorific = formule_arabe(q["name"], q.get("generation", ""))
    intro = f"{q['name']}, {honorific}, a dit : "   # la voix lit aussi la formule arabe
    texte = intro + parole            # une seule prise : prosodie naturelle
    voix = os.path.join(TTS_DIR, "voix.mp3")

    cle = cle_elevenlabs()
    if cle:
        starts, ends = voix_elevenlabs(texte, cle, voix)
        moteur = "ElevenLabs · Mustafa"
    else:
        starts, ends = voix_macos(texte, voix)
        moteur = "macOS · Thomas (repli : clé ElevenLabs introuvable)"

    mots = parole.split()
    t_nom, t_formule = [], []
    if starts:
        temps = minutage_mots(texte, len(intro), mots, starts, ends)
        debut, fin = temps[0][0], temps[-1][1]
        # Instants où la voix dit le nom puis la formule arabe (pour les allumer à l'écran)
        n0, n1 = 0, len(q["name"]) - 1
        f0 = intro.index(honorific)
        f1 = f0 + len(honorific) - 1
        t_nom = [round(starts[n0], 3), round(ends[n1], 3)]
        t_formule = [round(starts[f0], 3), round(ends[f1], 3)]
    else:
        temps = []
        fin = duree(voix)
        debut = fin * len(intro) / len(texte)   # estimation grossière

    props = {
        "name": q["name"],
        "generation": q.get("generation", ""),
        "honorific": honorific,
        "quote": parole,
        "book": book_from_source(q.get("source", "")),
        "voice": "salaf/tts/voix.mp3",
        "ambience": "salaf/vent.mp3",
        "quoteStart": round(debut, 3),
        "quoteEnd": round(fin, 3),
        "wordTimes": temps,
        "nameTimes": t_nom,
        "honorificTimes": t_formule,
    }
    with open(os.path.join(HERE, "salaf_props.json"), "w", encoding="utf-8") as f:
        json.dump(props, f, ensure_ascii=False, indent=2)
    print(f"✅ {q['name']} — {moteur} — parole {debut:.1f}→{fin:.1f} s → salaf_props.json")


if __name__ == "__main__":
    main()
