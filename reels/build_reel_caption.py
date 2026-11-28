#!/usr/bin/env python3
"""
build_reel_caption.py — Légende Instagram pour le Reel du jour.

Construite à partir du verset (current_verse.json). On ne saisit jamais le texte
coranique de mémoire : il provient des données authentifiées de verses.json.

Format : traduction du sens + référence + crédits (récitation / traduction) +
5 hashtags au maximum (limite Instagram depuis décembre 2025) : compte + coran +
2 tags du thème + 1 tag francophone tiré au hasard pour varier.
"""
import json
import os
import random

HERE = os.path.dirname(os.path.abspath(__file__))

# Limite Instagram : 5 hashtags par publication (depuis décembre 2025).
MAX_TAGS = 5

# Appel au partage (dernière ligne avant les hashtags). Les envois en message
# privé pèsent fortement dans la portée auprès des non-abonnés. Formulations
# sobres, sans promesse de récompense religieuse ; tirées au hasard pour varier.
CTA = [
    "🤍 Envoie ce rappel à quelqu'un qui en a besoin.",
    "📩 Partage-le à un frère ou une sœur.",
    "🔁 Partage ce rappel en story ou en message.",
]

# Identité du compte : toujours présents.
CORE = ["#UnJourUnSalaf", "#coran"]

# Découverte francophone (cœur de l'audience).
FR = [
    "#islam", "#islamfr", "#rappelislamique", "#quran", "#rappel", "#musulman", "#musulmane", "#islamfrance",
    "#religionislam", "#foimusulmane", "#musulmansdefrance", "#coranfr",
    "#versetducoran", "#paroledallah", "#mediterlecoran", "#spiritualite",
    "#recitationcoran", "#tajwid",
]

# Hashtags spécifiques au thème du verset (français uniquement).
THEME_TAGS = {
    "coran":    ["#leliredallah", "#mushaf", "#parolededieu"],
    "tawhid":   ["#tawhid", "#unicite", "#aqida"],
    "patience": ["#patience", "#sabr", "#endurance"],
    "jugement": ["#jourdujugement", "#audela", "#rappeldelamort"],
    "temps":    ["#letemps", "#viedicibas", "#mediter"],
    "paradis":  ["#paradis", "#jannah", "#recompense"],
    "enfer":    ["#enfer", "#jahannam", "#craintedallah"],
    "rahma":    ["#misericorde", "#rahma", "#espoir"],
    "tawba":    ["#repentir", "#tawba", "#pardon"],
    "shukr":    ["#gratitude", "#reconnaissance", "#alhamdulillah"],
    "tawakkul": ["#tawakkul", "#confianceenallah", "#certitude"],
    "birr":     ["#parents", "#birralwalidayn", "#famille"],
    "tafakkur": ["#meditation", "#creation", "#signesdallah"],
    "mort":     ["#rappeldelamort", "#audela", "#mort"],
    "taqwa":    ["#taqwa", "#piete", "#craintedallah"],
    "faraj":    ["#espoir", "#delivrance", "#patience"],
    "rappel":   ["#dhikr", "#rappeldallah", "#invocation"],
}

# Phrase d'accroche sobre par thème (première ligne, en français).
HOOK = {
    "coran":    "📖 Médite la Parole d'Allah",
    "tawhid":   "☝️ L'unicité d'Allah",
    "patience": "🤲 La patience (aṣ-ṣabr)",
    "jugement": "⚖️ Le Jour du Jugement",
    "temps":    "⏳ Le temps qui passe",
    "paradis":  "🌿 Le Paradis (al-Jannah)",
    "enfer":    "🔥 L'Enfer (an-Nār)",
    "rahma":    "🌸 La miséricorde d'Allah (ar-raḥma)",
    "tawba":    "🚪 Le repentir (at-tawba)",
    "shukr":    "🌾 La gratitude (ash-shukr)",
    "tawakkul": "🕊️ La confiance en Allah (at-tawakkul)",
    "birr":     "🏡 La bonté envers les parents (al-birr)",
    "tafakkur": "🌌 Méditer sur la création (at-tafakkur)",
    "mort":     "🕰️ Le rappel de la mort (al-mawt)",
    "taqwa":    "🛡️ La crainte pieuse (at-taqwā)",
    "faraj":    "🌅 Après la difficulté, la délivrance (al-faraj)",
    "rappel":   "📿 Le rappel d'Allah (adh-dhikr)",
}


def _hashtags(theme):
    # Précis d'abord (compte + coran + 2 tags du thème), puis complété au hasard.
    tags = list(CORE) + THEME_TAGS.get(theme, [])[:2]
    pris = {t.lower() for t in tags}
    reste = [t for t in FR if t.lower() not in pris]
    tags += random.sample(reste, max(0, MAX_TAGS - len(tags)))
    return tags[:MAX_TAGS]


def build_caption(v):
    theme = v.get("theme", "")
    hook = HOOK.get(theme, "📖 Verset du Coran")
    body = (
        f"{hook}\n\n"
        f"﴿ {v['verse_ar']} ﴾\n\n"
        f"« {v['translation']} »\n\n"
        f"— {v['ref']}\n"
        f"🎙️ Récitation : Mishary al-ʿAfāsī · Traduction du sens : Hamidullah"
    )
    return f"{body}\n\n{random.choice(CTA)}\n\n{' '.join(_hashtags(theme))}"


if __name__ == "__main__":
    v = json.load(open(os.path.join(HERE, "current_verse.json"), encoding="utf-8"))
    print(build_caption(v))
