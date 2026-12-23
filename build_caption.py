"""
build_caption.py — Constructeur de légende Instagram optimisée pour la portée.

Reconstruit la `caption` à partir des champs structurés de la citation
(quote, name, source, generation, theme) au lieu de réutiliser une légende
figée. Objectif : croissance organique (visibilité / abonnés).

Principes :

1. **Source épurée** : on ne garde que l'ouvrage (le site et le chapitre sont
   retirés) pour une mention propre et sobre.
2. **5 hashtags au maximum** : limite imposée par Instagram depuis décembre
   2025 (posts et reels). Priorité aux tags précis (compte + thème de la
   parole), complétés au hasard par un tag francophone large pour varier
   d'un jour à l'autre.
"""
import random

# Appel au partage (dernière ligne avant les hashtags). Les envois en message
# privé pèsent fortement dans la portée auprès des non-abonnés. Formulations
# sobres, sans promesse de récompense religieuse ; tirées au hasard pour varier.
CTA = [
    "🤍 Envoie ce rappel à quelqu'un qui en a besoin.",
    "📩 Partage-le à un frère ou une sœur.",
    "🔁 Partage ce rappel en story ou en message.",
]

# ── Pools de hashtags (français uniquement) ──────────────────────────────────
# Limite Instagram : 5 hashtags par publication (depuis décembre 2025).
MAX_TAGS = 5

# Identité du compte : toujours présents (cohérence de marque + tag propre).
CORE = ["#UnJourUnSalaf", "#salaf"]

# Découverte francophone (cœur de l'audience).
FR = [
    "#islamfr", "#rappelislamique", "#rappel", "#musulman", "#musulmane",
    "#islamfrance", "#religionislam", "#foimusulmane", "#musulmansdefrance",
    "#savoirislamique", "#piqurederappel", "#tawhid", "#minhajsalaf",
    "#parolesdesages", "#coranfr", "#sunnah", "#salafiyyah",
]

# Hashtags spécifiques au thème de la parole (français uniquement).
THEME = {
    "patience":   ["#patience"],
    "zuhd":       ["#renoncement"],
    "ilm":        ["#scienceislamique"],
    "samt":       ["#langue", "#silence"],
    "ikhlas":     ["#sincerite"],
    "amal_salih": ["#bonnesoeuvres"],
    "amal":       ["#bonnesoeuvres"],
    "wara":       ["#scrupule"],
    "ittiba":     ["#suivrelasunna"],
    "khashya":    ["#craintedallah"],
    "khawf":      ["#craintedallah"],
    "hawa":       ["#manhaj"],
    "sunnah":     ["#manhaj"],
    "bidah":      ["#manhaj"],
    "haqq":       ["#verite"],
    "manhaj":     ["#manhaj"],
    "adab":       ["#comportement"],
    "insaf":      ["#equite"],
    "salat":      ["#priere"],
    "ibada":      ["#adoration"],
    "jihad":      ["#effortsursoi"],
    "dhikr":      ["#rappeldallah"],
    "husn-dhann": ["#bonneopinion"],
    "muhasaba":   ["#introspection"],
    "hikma":      ["#sagesse"],
    "langue":     ["#langue", "#silence"],
    "dua":        ["#invocation"],
    "afw":        ["#pardon"],
    "muraqaba":   ["#consciencedallah"],
    "mahabba":    ["#amour"],
    "shajaa":     ["#courage"],
    "sidq":       ["#veracite"],
    "jud":        ["#generosite"],
    "sirr":       ["#discretion"],
    "hasad":      ["#jalousie"],
    "qanaa":      ["#contentement"],
    "birr":       ["#bonte"],
    "silat-rahim": ["#liensdeparente"],
    "ujb":        ["#vanite"],
    "zulm":       ["#injustice"],
    "amana":      ["#loyaute"],
    "muruaa":     ["#noblesse"],
    "wasatiyya":  ["#justemilieu"],
    "hilm":       ["#indulgence"],
    "ihsan":      ["#bienfaisance"],
    "islah":      ["#reconciliation"],
    "iffa":       ["#pudeur"],
}


# Compagnonnes du réservoir : la formule se met au féminin (légende et image).
# À compléter si une autre entre dans quotes_salaf.json.
FEMMES = {"Aisha"}


def _honorific(generation, name=""):
    # Compagnon -> radiallahu anhu (anha au féminin) ; Tabiʿi / Atbaʿ -> rahimahullah.
    if generation != "sahabi":
        return "(rahimahullah)"
    return "(radiallahu anha)" if name in FEMMES else "(radiallahu anhu)"


def clean_source(source):
    """Ne garde que l'ouvrage : retire le site (après le tiret) et le chapitre."""
    s = (source or "").strip()
    if not s:
        return s
    # Couper le site (après un tiret cadratin/demi-cadratin/court).
    for sep in (" — ", " – ", " - "):
        if sep in s:
            s = s.split(sep, 1)[0]
            break
    # Couper la précision après une virgule (chapitre, tome/page, etc.).
    s = s.split(",", 1)[0]
    return s.strip()


def _hashtags(theme):
    # Précis d'abord (compte + thème), puis complété au hasard jusqu'à 5.
    tags = list(CORE) + THEME.get(theme, [])
    pris = {t.lower() for t in tags}
    reste = [t for t in FR if t.lower() not in pris]
    tags += random.sample(reste, max(0, MAX_TAGS - len(tags)))
    return tags[:MAX_TAGS]


def build_caption(q):
    """Construit la légende complète à partir d'une entrée de citation."""
    quote = q.get("quote", "").strip()
    name = q.get("name", "").strip()
    source = clean_source(q.get("source", ""))
    honor = _honorific(q.get("generation", ""), name)
    tags = " ".join(_hashtags(q.get("theme", "")))

    body = f"« {quote} »\n\n— {name} {honor}"
    if source:
        body += f"\n📖 {source}"
    return f"{body}\n\n{random.choice(CTA)}\n\n{tags}"


if __name__ == "__main__":
    # Démo rapide
    import json
    db = json.load(open("quotes_salaf.json", encoding="utf-8"))
    for q in random.sample(db, 3):
        print("─" * 60)
        print(build_caption(q))
