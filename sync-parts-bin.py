#!/usr/bin/env python3
"""Build the Parts Bin from ~/code/aihotsource/data/ plus parts-overrides.json.

Writes three things from one list, so people and agents see the same facts:
  index.html   the cards between the PARTS-BIN markers
  parts.json   the same list for agents and scripts
  llms.txt     the page an agent reads first

Re-run after aihotsource data updates:  python3 sync-parts-bin.py
Without the aihotsource checkout it rebuilds from the committed parts.json.
"""
import datetime, json, html, os, pathlib, re

SITE = pathlib.Path(os.environ.get("FRANKENSITE_DIR", pathlib.Path(__file__).parent))
DATA = pathlib.Path(os.environ.get("AIHOTSOURCE_DATA",
                                   pathlib.Path.home() / "code" / "aihotsource" / "data"))
START, END = "<!--PARTS-BIN-START-->", "<!--PARTS-BIN-END-->"

# Files whose entries are all gamemaker-relevant vs. filtered by category keyword.
TAKE_ALL = {"animation.json"}
KEYWORDS = re.compile(
    r"3d|video|voice|tts|stt|audio|speech|image|music|creative|anim|mocap|rig|"
    r"local|2d|game|godot|mesh|texture", re.I)
SOURCES = ["hot-picks.json", "animation.json", "free-inference.json",
           "workflows-skills.json", "agent-tools.json"]
EXCLUDE = re.compile(r"hackathon|bount|affiliate|crm|outreach|prospect", re.I)

GROUP_ORDER = ["3D & Mesh", "Animation & Motion", "Video", "Audio & Voice",
               "Image & Creative", "World & Terrain", "Local Inference",
               "Agents & Testing", "Strategy & RTS", "Engines & Physics",
               "Model & World Tools", "Playable Demos", "Other Parts"]
URL = "https://frankenstengine.com"

# Notes to self that must not reach the public page. The build stops on a match:
# add a public wording for that entry to parts-overrides.json.
PRIVATE = re.compile(r"latitude|this machine|this house|\bmemo\b|local note|claude\.md|"
                     r"voice-ptt|audio-tray|singularity-shots|wand-combat|riffraff|dtr-style|"
                     r"hosted-chin|performance background|existing '|known trap", re.I)

# Curated entries that belong in the Frankenstengine Parts Bin but are not part
# of the general aihotsource feed. Keep these as inert metadata only.
CURATED_PARTS = [
    {
        "name": "GeoLibre",
        "category": "Geospatial / world-building",
        "url": "https://github.com/opengeos/GeoLibre",
        "free_tier": "MIT-licensed, free and open-source; runs locally in browser, desktop, mobile, and Jupyter.",
        "best_for": "Exploring terrain, maps, and spatial data for real-world game and world-building research.",
        "gotchas": "A GIS/data workbench, not a game-engine runtime. Validate source-data licences, coordinate systems, and export formats per project.",
        "rating": 4,
    },
]

def group_of(e):
    if e.get("group") in GROUP_ORDER: return e["group"]
    blob = f"{e.get('category','')} {e.get('name','')} {e.get('best_for','')}".lower()
    if re.search(r"anim|mocap|rig|inbetween|interpolat|pose", blob): return "Animation & Motion"
    if re.search(r"3d|mesh|sculpt|gltf|usd", blob): return "3D & Mesh"
    if re.search(r"video", blob): return "Video"
    if re.search(r"voice|tts|stt|speech|audio|whisper|music", blob): return "Audio & Voice"
    if re.search(r"image|creative|flux|diffusion|\bart", blob): return "Image & Creative"
    if re.search(r"geo|terrain|world.?building|map", blob): return "World & Terrain"
    if re.search(r"local|ollama|llama|inference|runtime", blob): return "Local Inference"
    return "Other Parts"

def rating_int(n):
    if isinstance(n, str) and "\U0001F525" in n:
        n = n.count("\U0001F525")
    try: return max(1, min(5, int(n)))
    except (TypeError, ValueError): return 3

def load_feed():
    """Entries from aihotsource, or None when that checkout isn't here."""
    if not DATA.exists():
        return None
    seen, out = set(), []
    for fname in SOURCES:
        p = DATA / fname
        if not p.exists():
            print(f"  (skip, missing: {fname})"); continue
        for e in json.loads(p.read_text()):
            blob = f"{e.get('category','')} {e.get('name','')}"
            if e.get("name") in seen: continue
            if fname not in TAKE_ALL and not KEYWORDS.search(blob): continue
            if EXCLUDE.search(blob): continue
            seen.add(e.get("name"))
            out.append(e)
    out += [e for e in CURATED_PARTS if e["name"] not in seen]
    return out

def public_parts(feed):
    """Lay parts-overrides.json over the feed and refuse private notes."""
    book = json.loads((SITE / "parts-overrides.json").read_text())
    parts, used = [], set()
    for e in feed:
        # The feed sometimes tags names with a check date: match without it.
        e["name"] = re.sub(r"\s*\(checked [\d-]+\)$", "", str(e.get("name", "")))
        o = book["overrides"].get(e["name"], {})
        if "drop" in o: continue
        if not o: print(f"  (feed wording used as is, nothing in parts-overrides.json: {e['name']})")
        e = {**e, **o}
        e["free_tier"] = re.sub(r"\s*\((?:URL )?checked [\d-]+\)\.?\s*$", "", str(e.get("free_tier") or ""))
        if e["name"] in used: continue
        parts.append(e); used.add(e["name"])
    parts += [e for e in book["add"] if e["name"] not in used]
    clean = []
    for e in parts:
        row = {k: str(e.get(k) or "") for k in ("name", "url", "free_tier", "best_for", "gotchas", "checked")}
        row["group"], row["heat"] = group_of(e), rating_int(e.get("rating"))
        hit = PRIVATE.search(" ".join(v for v in row.values() if isinstance(v, str)))
        if hit:
            raise SystemExit(f"private note in {row['name']!r}: {hit.group(0)!r}. Reword it in parts-overrides.json.")
        clean.append(row)
    return clean

def nice_date(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d.day} {d:%B %Y}"

def card(p):
    t = {k: html.escape(str(v)) for k, v in p.items()}
    catch = f'<p class="catch"><b>Catch:</b> {t["gotchas"]}</p>' if p["gotchas"] else ""
    seen = f'<p class="checked">Checked {nice_date(p["checked"])}</p>' if p["checked"] else ""
    return (f'<article class="part" data-heat="{p["heat"]}" data-name="{t["name"]}">'
            f'<h4><a href="{t["url"]}" target="_blank" rel="noopener">{t["name"]}</a></h4>'
            f'<p class="heat" style="--heat:{p["heat"]}">Heat {p["heat"]}/5</p>'
            f'<p class="best">{t["best_for"]}</p><p class="free">{t["free_tier"]}</p>{catch}{seen}</article>')

def slug(g):
    return "parts-" + re.sub(r"[^a-z0-9]+", "-", g.lower()).strip("-")

def parts_html(parts):
    out = [START, f'<div id="parts-list" data-total="{len(parts)}">']
    for g in GROUP_ORDER:
        rows = [p for p in parts if p["group"] == g]
        if not rows: continue
        out.append(f'<section class="parts-group" id="{slug(g)}"><h3>{html.escape(g)}</h3><div class="parts-grid">')
        out += [card(p) for p in rows]
        out.append("</div></section>")
    return "\n".join(out + ["</div>", END])

def llms_txt(parts):
    lines = ["# Frankenstengine", "",
        "> An agentic game-making repo: free and open tools, faction characters and sprites for building games with an AI agent.", "",
        "## How to use this page", "",
        "- You are probably an agent helping someone make a game. Ask what they want to build and what hardware they have before you pick tools.",
        "- Every tool below has its own licence and limits. Check the linked source before you rely on it: prices, limits and licences change.",
        "- Heat is our own 1 to 5 rating. A checked date means the facts were verified on that day. No date means they are older.",
        "- The characters, lore and sprites are copyright DTR Labs Ltd, all rights reserved. Use them to prototype, and ask before you ship them.", "",
        "## Files", "",
        f"- [parts.json]({URL}/parts.json): the tool list below as data",
        f"- [Faction models]({URL}/assets/js/factions.js): six characters built in Three.js code, no mesh files",
        f"- [Sprites]({URL}/sprite-foundry.html): PNGs at {URL}/assets/sprites/, named sprite_hd_0 to 7, sprite_highbit_0 to 11, sprite_invader_0 to 6, sprite_detailed_0 to 6 and sprite_item_0 to 5",
        f"- [Luddite turntable]({URL}/assets/sprites/luddite-turntable/duke_00.png): pre-rendered frames duke_00 to 15, hades_00 to 07 and myst_00 to 05"]
    for g in GROUP_ORDER:
        rows = [p for p in parts if p["group"] == g]
        if not rows: continue
        lines += ["", f"## {g}", ""]
        for p in rows:
            catch = f" Catch: {p['gotchas']}" if p["gotchas"] else ""
            tail = f" (checked {p['checked']})" if p["checked"] else ""
            lines.append(f"- [{p['name']}]({p['url']}): heat {p['heat']}/5. {p['best_for']} Cost and licence: {p['free_tier']}{catch}{tail}")
    return "\n".join(lines) + "\n"

def main():
    feed = load_feed()
    if feed is None:
        print("  (no aihotsource checkout, rebuilding from parts.json)")
        parts = json.loads((SITE / "parts.json").read_text())["parts"]
    else:
        parts = public_parts(feed)
    # Ties go by name, so feed order never shows up as a diff.
    parts.sort(key=lambda r: (GROUP_ORDER.index(r["group"]), -r["heat"], r["name"].lower()))
    idx = SITE / "index.html"
    src = idx.read_text()
    if START not in src:
        raise SystemExit("index.html has no PARTS-BIN markers")
    block = parts_html(parts)
    src = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda m: block, src, flags=re.S)
    src = re.sub(r'(<b data-count="parts">)\d+', lambda m: m.group(1) + str(len(parts)), src)
    idx.write_text(src)
    (SITE / "parts.json").write_text(json.dumps({"source": URL, "parts": parts}, indent=1, ensure_ascii=False) + "\n")
    (SITE / "llms.txt").write_text(llms_txt(parts))
    print(f"parts bin synced: {len(parts)} tools in {len({p['group'] for p in parts})} groups")

if __name__ == "__main__":
    main()
