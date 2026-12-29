#!/usr/bin/env python3
"""Inject gamemaker-relevant tools from ~/code/aihotsource/data/ into index.html.

Re-run after aihotsource data updates:  python3 sync-parts-bin.py
Idempotent: replaces everything between the PARTS-BIN markers.
"""
import json, html, os, pathlib, re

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
               "Image & Creative", "World & Terrain", "Local Inference", "Other Parts",
               "Strategy & RTS", "Engines & Physics", "Model & World Tools",
               "Agent Tools", "Playable Demos"]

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
    # No rating set below: these get the neutral three flames until someone ranks them.
    {
        "name": "Hobman Industries flight demo",
        "group": "Playable Demos",
        "category": "Flight / telekinesis",
        "url": "https://hobmanindustries.com/flight-demo/",
        "free_tier": "Free to play in the browser.",
        "best_for": "Trying string-supported flight and telekinesis: drones and strings hold up the pilot and the cargo.",
        "gotchas": "A concept visualisation, not a validated engineering or safety model.",
    },
    {
        "name": "Godot Open RTS",
        "group": "Strategy & RTS",
        "category": "RTS game",
        "url": "https://github.com/lampe-games/godot-open-rts",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "A small, clean RTS in Godot 4 to learn from or use as a template: resources, land and air units, matches against AI.",
        "gotchas": "Last commit January 2025; the project targets Godot 4.3.",
    },
    {
        "name": "OpenRTS",
        "group": "Strategy & RTS",
        "category": "RTS engine",
        "url": "https://github.com/methusalah/OpenRTS",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "A 3D RTS engine with its own map editor.",
        "gotchas": "Java and jMonkeyEngine 3. The authors call it unfinished.",
    },
    {
        "name": "Star Ruler 2",
        "group": "Strategy & RTS",
        "category": "4X / RTS game",
        "url": "https://github.com/BlindMindStudios/StarRuler2-Source",
        "free_tier": "Source code is MIT-licensed.",
        "best_for": "Studying a complete, large-scale space strategy game.",
        "gotchas": "The art and 3D models are CC BY-NC: no commercial use. Last commit 2020.",
    },
    {
        "name": "Unciv",
        "group": "Strategy & RTS",
        "category": "Turn-based strategy",
        "url": "https://github.com/yairm210/Unciv",
        "free_tier": "MPL 2.0, free and open-source.",
        "best_for": "Studying turn-based strategy rules and AI in an actively developed game.",
        "gotchas": "MPL 2.0: changes you distribute to its files must stay open.",
    },
    {
        "name": "OpenRA",
        "group": "Strategy & RTS",
        "category": "RTS engine",
        "url": "https://github.com/OpenRA/OpenRA",
        "free_tier": "GPL v3, free and open-source.",
        "best_for": "Studying how a mature classic-style RTS engine works.",
        "gotchas": "GPL: a game that includes its code must be released under the GPL too.",
    },
    {
        "name": "Recoil",
        "group": "Strategy & RTS",
        "category": "RTS engine",
        "url": "https://github.com/beyond-all-reason/RecoilEngine",
        "free_tier": "GPL, free and open-source.",
        "best_for": "Studying large-scale RTS battles; it continues the Spring engine.",
        "gotchas": "GPL: a game that includes its code must be released under the GPL too.",
    },
    {
        "name": "Rustfield",
        "group": "Strategy & RTS",
        "category": "Pathfinding",
        "url": "https://github.com/Ruddle/rustfield",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Seeing flow-field pathfinding work, for moving large groups of units.",
        "gotchas": "A small demonstration in Rust. Last commit 2019.",
    },
    {
        "name": "GDevelop",
        "group": "Engines & Physics",
        "category": "No-code game engine",
        "url": "https://github.com/4ian/GDevelop",
        "free_tier": "Engine and editor are MIT-licensed.",
        "best_for": "Making a first game without writing code.",
        "gotchas": "The GDevelop name and logo are not covered by the licence.",
    },
    {
        "name": "Bevy",
        "group": "Engines & Physics",
        "category": "Game engine",
        "url": "https://github.com/bevyengine/bevy",
        "free_tier": "MIT or Apache 2.0, free and open-source.",
        "best_for": "Entity-component games written in Rust.",
    },
    {
        "name": "Jolt Physics",
        "group": "Engines & Physics",
        "category": "Physics engine",
        "url": "https://github.com/jrouwe/JoltPhysics",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Rigid-body physics for 3D games.",
        "gotchas": "A C++ library, so it needs an engine or bindings around it.",
    },
    {
        "name": "PB-MPM",
        "group": "Engines & Physics",
        "category": "Physics simulation",
        "url": "https://github.com/electronicarts/pbmpm",
        "free_tier": "BSD 3-Clause, free and open-source.",
        "best_for": "Particle-based material simulation on the GPU, in the browser.",
        "gotchas": "Needs a WebGPU browser; the readme rules out Firefox and says it isn't tuned for mobile.",
    },
    {
        "name": "Frank Engine",
        "group": "Engines & Physics",
        "category": "Game engine",
        "url": "https://github.com/KilledByAPixel/FrankEngine",
        "free_tier": "MIT terms, free and open-source.",
        "best_for": "A C++ game engine with a built-in level editor.",
        "gotchas": "Uses DirectX; bundled third-party parts have their own licences.",
    },
    {
        "name": "Beehave",
        "group": "Engines & Physics",
        "category": "Unit behaviour",
        "url": "https://github.com/bitbrain/beehave",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Behaviour trees for Godot characters and bosses, with a debug view.",
    },
    {
        "name": "big-brain",
        "group": "Engines & Physics",
        "category": "Unit behaviour",
        "url": "https://github.com/zkat/big-brain",
        "free_tier": "Apache 2.0, free and open-source.",
        "best_for": "Utility AI for Bevy: units score their options and pick the best.",
        "gotchas": "Check that it supports your Bevy version.",
    },
    {
        "name": "glTF-Transform",
        "group": "Model & World Tools",
        "category": "Model optimisation",
        "url": "https://github.com/donmccurdy/glTF-Transform",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Shrinking and cleaning up glTF models before they go on the web.",
    },
    {
        "name": "meshoptimizer",
        "group": "Model & World Tools",
        "category": "Model optimisation",
        "url": "https://github.com/zeux/meshoptimizer",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Simplifying and compressing meshes so they load and draw faster.",
    },
    {
        "name": "Spark",
        "group": "Model & World Tools",
        "category": "Gaussian splats",
        "url": "https://github.com/sparkjsdev/spark",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Showing Gaussian splats next to ordinary models in Three.js.",
    },
    {
        "name": "SuperSplat",
        "group": "Model & World Tools",
        "category": "Gaussian splats",
        "url": "https://github.com/playcanvas/supersplat",
        "free_tier": "MIT-licensed; runs in the browser.",
        "best_for": "Inspecting, editing and publishing Gaussian splats.",
    },
    {
        "name": "XR Blocks",
        "group": "Model & World Tools",
        "category": "VR / AR",
        "url": "https://github.com/google/xrblocks",
        "free_tier": "Apache 2.0, free and open-source.",
        "best_for": "Prototyping VR and AR scenes with AI features.",
    },
    {
        "name": "Pascal Editor",
        "group": "Model & World Tools",
        "category": "3D building editor",
        "url": "https://github.com/pascalorg/editor",
        "free_tier": "MIT-licensed; runs in the browser.",
        "best_for": "Building levels, walls, roofs and rooms, by hand or through an agent.",
        "gotchas": "Made for architecture, not game levels.",
    },
    {
        "name": "ArtCraft",
        "group": "Model & World Tools",
        "category": "Art creation",
        "url": "https://github.com/storytold/artcraft",
        "free_tier": "MIT or Apache 2.0, free and open-source.",
        "best_for": "Staging a scene in 2D or 3D before generating images and video from it.",
        "gotchas": "The AI models you choose may have their own costs and terms.",
    },
    {
        "name": "PhotoCraft",
        "group": "Model & World Tools",
        "category": "Image editor",
        "url": "https://github.com/storytold/photocraft",
        "free_tier": "MIT or Apache 2.0, free and open-source.",
        "best_for": "Layered image editing, including PSD files, in an offline app.",
    },
    {
        "name": "Godot MCP",
        "group": "Agent Tools",
        "category": "Agent control",
        "url": "https://github.com/Coding-Solo/godot-mcp",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Letting an agent launch the Godot editor, run projects and read debug output.",
    },
    {
        "name": "Blender MCP",
        "group": "Agent Tools",
        "category": "Agent control",
        "url": "https://github.com/ahujasid/blender-mcp",
        "free_tier": "GPL v3 or later, free and open-source.",
        "best_for": "Letting an agent work in Blender.",
        "gotchas": "Up to version 2.3.4 it was MIT-licensed; from 2.4.0 it is GPL.",
    },
    {
        "name": "Three.js Skills",
        "group": "Agent Tools",
        "category": "Agent skills",
        "url": "https://github.com/CloudAI-X/threejs-skills",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Giving Claude Code current Three.js knowledge.",
        "gotchas": "Pinned to a specific Three.js release, so match your version.",
    },
    {
        "name": "Three.js + ECS + TypeScript Skills",
        "group": "Agent Tools",
        "category": "Agent skills",
        "url": "https://github.com/Nice-Wolf-Studio/claude-skills-threejs-ecs-ts",
        "free_tier": "MIT-licensed, free and open-source.",
        "best_for": "Claude Code skills for mobile-friendly Three.js games built from entities and components.",
    },
]

def group_of(e):
    if e.get("group") in GROUP_ORDER: return e["group"]
    blob = f"{e.get('category','')} {e.get('name','')} {e.get('best_for','')}".lower()
    if re.search(r"anim|mocap|rig|inbetween|interpolat|pose", blob): return "Animation & Motion"
    if re.search(r"3d|mesh|sculpt|gltf|usd", blob): return "3D & Mesh"
    if re.search(r"video", blob): return "Video"
    if re.search(r"voice|tts|stt|speech|audio|whisper|music", blob): return "Audio & Voice"
    if re.search(r"image|creative|flux|diffusion|art", blob): return "Image & Creative"
    if re.search(r"geo|terrain|world.?building|map", blob): return "World & Terrain"
    if re.search(r"local|ollama|llama|inference|runtime", blob): return "Local Inference"
    return "Other Parts"

def rating_int(n):
    if isinstance(n, str) and "\U0001F525" in n:
        n = n.count("\U0001F525")
    try: return max(1, min(5, int(n)))
    except (TypeError, ValueError): return 3

def flames(n):
    return "&#128293;" * rating_int(n)

def card(e):
    name, url = html.escape(str(e.get("name",""))), html.escape(str(e.get("url","#")))
    free = html.escape(str(e.get("free_tier","")))
    best = html.escape(str(e.get("best_for","")))
    got = html.escape(str(e.get("gotchas","")))
    gline = f'<p class="pb-gotcha">&#9888; {got}</p>' if got else ""
    return (f'<div class="pb-card"><div class="pb-head"><a href="{url}" target="_blank" '
            f'rel="noopener">{name}</a><span class="pb-fl">{flames(e.get("rating"))}</span></div>'
            f'<p class="pb-free">{free}</p><p class="pb-best">{best}</p>{gline}</div>')

def main():
    seen, groups = set(), {g: [] for g in GROUP_ORDER}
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
            groups[group_of(e)].append(e)

    for e in CURATED_PARTS:
        if e["name"] in seen:
            continue
        seen.add(e["name"])
        groups[group_of(e)].append(e)

    parts = []
    for g in GROUP_ORDER:
        if not groups[g]: continue
        cards = "\n".join(card(e) for e in sorted(groups[g], key=lambda e: -rating_int(e.get("rating"))))
        parts.append(f'<div class="pb-group"><h3 class="pb-group-title">{g}</h3>'
                     f'<div class="pb-grid">{cards}</div></div>')

    parts_html = "\n".join(parts)
    section = f'''{START}
<section class="parts-bin" id="parts-bin" style="padding:4rem 1.5rem;max-width:1200px;margin:0 auto;">
  <div class="section-title">The Parts Bin</div>
  <p style="text-align:center;font-size:0.72rem;color:#666;max-width:560px;margin:-0.8rem auto 2.2rem;line-height:1.8;">
    Every monster starts as parts. Free and open tools for stitching games together &mdash;
    ranked by heat, flagged for gotchas. Full board at
    <a href="https://aihotsource.vercel.app" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;">aihotsource.vercel.app</a>.
  </p>
  <style>
    .pb-group{{margin-bottom:2.2rem}}
    .pb-group-title{{font-family:'Orbitron',monospace;font-size:0.75rem;letter-spacing:0.18em;text-transform:uppercase;color:var(--accent);margin-bottom:0.9rem}}
    .pb-grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px}}
    .pb-card{{border:1px solid #1a1a2e;background:var(--bg2);padding:12px 14px;transition:border-color .3s}}
    .pb-card:hover{{border-color:#f9731640}}
    .pb-head{{display:flex;justify-content:space-between;gap:8px;align-items:baseline}}
    .pb-head a{{color:#c8c8d0;font-size:0.78rem;font-weight:700;text-decoration:none}}
    .pb-head a:hover{{color:var(--accent)}}
    .pb-fl{{font-size:0.55rem;white-space:nowrap}}
    .pb-free{{font-size:0.65rem;color:#888;margin-top:5px;line-height:1.5}}
    .pb-best{{font-size:0.62rem;color:#555;margin-top:4px;line-height:1.5}}
    .pb-gotcha{{font-size:0.6rem;color:#b08440;margin-top:6px;border-top:1px dashed #1a1a2e;padding-top:6px;line-height:1.5}}
  </style>
{parts_html}
</section>
{END}'''.replace("{{", "{").replace("}}", "}")

    idx = SITE / "index.html"
    src = idx.read_text()
    if START in src:
        src = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda m: section, src, flags=re.S)
    else:
        anchor = '<!-- PHILOSOPHY: DON\'T BUILD THE MONSTER -->'
        src = src.replace(anchor, section + "\n\n" + anchor)
    idx.write_text(src)
    n = sum(len(v) for v in groups.values())
    print(f"parts bin synced: {n} tools in {sum(1 for v in groups.values() if v)} groups")

if __name__ == "__main__":
    main()
