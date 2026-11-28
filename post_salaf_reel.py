#!/usr/bin/env python3
"""
post_salaf_reel.py — Publie la parole du jour en REEL (remplace l'image de 17h17).

Chaîne (daily_post.yml) :
    fetch_caption.py          → daily_quote.json (parole vérifiée + légende)
    reels/build_salaf_reel.py → voix ElevenLabs + reels/salaf_props.json
    remotion render Salaf     → reels/out/salaf_reel.mp4
    post_salaf_reel.py        → hébergement GitHub Release + publication Reel

Calqué sur reels/post_reel.py (même hébergement, même attente du traitement).
Dès que Instagram confirme la publication, on écrit `salaf_publie.ok` : le
workflow s'en sert pour NE PAS publier l'image de repli (pas de double post),
même si une étape plante après coup.

Essai à blanc (aucun appel réseau) :
    python3 post_salaf_reel.py --dry-run
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
VIDEO_NAME = "salaf_reel.mp4"
VIDEO_PATH = os.path.join(HERE, "reels", "out", VIDEO_NAME)
QUOTE_PATH = os.path.join(HERE, "daily_quote.json")
MARQUEUR = os.path.join(HERE, "salaf_publie.ok")
RELEASE_TAG = "daily-salaf-reels"

DRY_RUN = "--dry-run" in sys.argv


def charger_parole():
    if os.path.exists(QUOTE_PATH):
        return json.load(open(QUOTE_PATH, encoding="utf-8"))
    if DRY_RUN:  # essai à blanc sans fetch_caption.py : 1re parole de la base
        from build_caption import build_caption
        q = json.load(open(os.path.join(HERE, "quotes_salaf.json"), encoding="utf-8"))[0]
        return {**q, "caption": build_caption(q)}
    raise SystemExit("daily_quote.json introuvable — fetch_caption.py a-t-il été exécuté ?")


q = charger_parole()
caption = q["caption"]
print(f"Parole : {q['name']} — {len(q['quote'])} caractères")

if not os.path.exists(VIDEO_PATH):
    raise SystemExit(f"{VIDEO_PATH} introuvable — le rendu Remotion a-t-il réussi ?")
print(f"Vidéo  : {VIDEO_PATH} ({os.path.getsize(VIDEO_PATH) / 1e6:.1f} Mo)")

if DRY_RUN:
    print("─" * 50 + "\n" + caption + "\n" + "─" * 50)
    print("Essai à blanc : rien n'est envoyé (ni GitHub, ni Instagram).")
    raise SystemExit(0)


from ig_publish_common import make_session, renew_token_and_persist, REPO, IG_API  # noqa: E402

ACCESS_TOKEN = os.environ["INSTAGRAM_ACCESS_TOKEN"]
USER_ID = os.environ["INSTAGRAM_USER_ID"]
GITHUB_TOKEN = os.environ["GITHUB_TOKEN"]
SECRETS_TOKEN = os.environ.get("GH_PAT") or GITHUB_TOKEN
GH_HEADERS = {"Authorization": f"token {GITHUB_TOKEN}", "Accept": "application/vnd.github+json"}
GH_SECRETS_HEADERS = {"Authorization": f"token {SECRETS_TOKEN}", "Accept": "application/vnd.github+json"}
TIMEOUT = (10, 120)

http = make_session()

# ── 0. Renouveler le token Instagram (expire tous les 60 jours) ──────────────
ACCESS_TOKEN = renew_token_and_persist(http, ACCESS_TOKEN, GH_SECRETS_HEADERS, TIMEOUT)

# ── 1. Héberger la vidéo via GitHub Releases (URL publique) ──────────────────
print("Upload de la vidéo sur GitHub Releases...")
rel = http.get(f"https://api.github.com/repos/{REPO}/releases/tags/{RELEASE_TAG}",
               headers=GH_HEADERS, timeout=TIMEOUT)
if rel.status_code == 404:
    rel = http.post(f"https://api.github.com/repos/{REPO}/releases",
                    headers=GH_HEADERS,
                    json={"tag_name": RELEASE_TAG, "name": "Daily Salaf reels",
                          "body": "Auto-generated Salaf reels"},
                    timeout=TIMEOUT)
rel_data = rel.json()
if "id" not in rel_data:
    raise SystemExit(f"Release '{RELEASE_TAG}' inaccessible (HTTP {rel.status_code}) : {rel_data}")
release_id = rel_data["id"]

assets = http.get(f"https://api.github.com/repos/{REPO}/releases/{release_id}/assets",
                  headers=GH_HEADERS, timeout=TIMEOUT)
for asset in assets.json():
    if asset["name"] == VIDEO_NAME:
        http.delete(f"https://api.github.com/repos/{REPO}/releases/assets/{asset['id']}",
                    headers=GH_HEADERS, timeout=TIMEOUT)

with open(VIDEO_PATH, "rb") as f:
    up = http.post(
        f"https://uploads.github.com/repos/{REPO}/releases/{release_id}/assets?name={VIDEO_NAME}",
        headers={**GH_HEADERS, "Content-Type": "video/mp4"}, data=f, timeout=TIMEOUT)
if up.status_code not in (200, 201):
    raise Exception(f"Erreur upload GitHub Release : {up.json()}")
video_url = up.json()["browser_download_url"]
print(f"URL publique : {video_url}")

# ── 2. Créer le container Reel ───────────────────────────────────────────────
print("Création du container Reel...")
create = http.post(f"{IG_API}/{USER_ID}/media",
                   data={"media_type": "REELS", "video_url": video_url,
                         "caption": caption, "share_to_feed": "true",
                         "access_token": ACCESS_TOKEN},
                   timeout=TIMEOUT)
create_data = create.json()
print("Create media response:", create_data)
if "id" not in create_data:
    raise Exception(f"Erreur création media : {create_data}")
creation_id = create_data["id"]

# ── 3. Attendre la fin du traitement vidéo ───────────────────────────────────
print("Attente du traitement de la vidéo...")
MAX_ATTEMPTS, POLL_DELAY = 40, 10   # jusqu'à ~6,5 min
for attempt in range(1, MAX_ATTEMPTS + 1):
    st = http.get(f"{IG_API}/{creation_id}",
                  params={"fields": "status_code", "access_token": ACCESS_TOKEN},
                  timeout=TIMEOUT)
    status_code = st.json().get("status_code")
    print(f"   Tentative {attempt}/{MAX_ATTEMPTS} : status = {status_code}")
    if status_code == "FINISHED":
        break
    if status_code == "ERROR":
        raise Exception(f"Container Instagram en ERROR : {st.json()}")
    time.sleep(POLL_DELAY)
else:
    raise Exception("Container Reel non prêt après le délai maximum")

# ── 4. Publier ───────────────────────────────────────────────────────────────
print("Publication...")
pub = http.post(f"{IG_API}/{USER_ID}/media_publish",
                data={"creation_id": creation_id, "access_token": ACCESS_TOKEN},
                timeout=TIMEOUT)
pub_data = pub.json()
print("Publish response:", pub_data)
if "id" not in pub_data:
    raise Exception(f"Erreur publication : {pub_data}")

# Marqueur AVANT tout le reste : le workflow ne publiera pas l'image de repli.
open(MARQUEUR, "w").write(pub_data["id"])
print(f"Publication réussie ! Reel ID : {pub_data['id']}")

# ── 5. Nettoyage (le tracker est mis à jour par fetch_caption.py) ────────────
if os.path.exists(QUOTE_PATH):
    os.remove(QUOTE_PATH)
