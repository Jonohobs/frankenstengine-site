#!/usr/bin/env python3
"""Re-shoot the Luddite turntable frames from the live 3D model.

Run after changing the Luddite in assets/js/factions.js:
    pip install playwright pillow && python3 tools/bake-turntables.py
"""
import base64, functools, http.server, io, math, os, pathlib, threading
from PIL import Image, ImageEnhance
from playwright.sync_api import sync_playwright

SITE = pathlib.Path(__file__).resolve().parent.parent
OUT = SITE / "assets/sprites/luddite-turntable"
MODES = {  # frames, render size, backdrop, zoom
    "duke": (16, (240, 240), ("#17100e", "#17100e"), 1.0),
    "hades": (8, (1024, 768), ("#a8431a", "#1c0a10"), 1.0),
    "myst": (6, (1024, 768), ("#4c555b", "#14181c"), 0.8),
}

def finish(mode, im):
    if mode == "duke":
        im = ImageEnhance.Color(im.resize((120, 120), Image.BOX)).enhance(1.5)
        return ImageEnhance.Contrast(im).enhance(1.25).quantize(20, dither=0).convert("RGB").resize((240, 240), Image.NEAREST).quantize(20, dither=0)
    if mode == "hades":
        warm = Image.merge("RGB", [c.point(f) for c, f in zip(im.split(), (lambda v: min(255, v * 1.14), lambda v: v * 0.86, lambda v: v * 0.84 + 10))])
        return ImageEnhance.Contrast(warm).enhance(1.25).quantize(96)
    return ImageEnhance.Color(ImageEnhance.Brightness(im).enhance(0.86)).enhance(0.35).quantize(96)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=SITE))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    page = p.chromium.launch(executable_path=os.environ.get("CHROMIUM"), args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader"]).new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/llms.txt")
    page.set_content('<base href="http://127.0.0.1:%d/"><script type="importmap">{"imports":{"three":"/assets/vendor/three/three.module.min.js"}}</script><canvas></canvas>' % server.server_port)
    for mode, (count, (w, h), field, zoom) in MODES.items():
        for i in range(count):
            shot = page.evaluate("""async ([w, h, field, zoom, yaw]) => {
                const { Stage } = await import('/assets/js/stage.js');
                const c = document.querySelector('canvas');
                window.s ??= new Stage(c, 'luddite');
                c.width = w; c.height = h;
                Object.assign(s, { faction: { field }, layout: () => ({ zoom }), yaw, spin: 0, swap: -1e6, visible: false });
                s.draw(1500, 0);
                return c.toDataURL('image/png').split(',')[1];
            }""", [w, h, list(field), zoom, i / count * math.tau])
            im = Image.open(io.BytesIO(base64.b64decode(shot))).convert("RGB")
            finish(mode, im).save(OUT / f"{mode}_{i:02d}.png", optimize=True)
        print(mode, count)
server.shutdown()
