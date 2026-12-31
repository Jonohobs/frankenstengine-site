// Draws faction models into any number of canvases with one shared WebGL
// context, so a page of six models costs one context instead of six.
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';
import { FACTIONS } from './factions.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
let renderer, environment;
const stages = new Set();
const scenes = new Map();

function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setScissorTest(true);
  const pmrem = new THREE.PMREMGenerator(renderer);
  environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  requestAnimationFrame(tick);
}

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(0,0,0,.34)'); r.addColorStop(0.35, 'rgba(0,0,0,.2)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

// Every surface catches a thin light on its edges, so a figure always
// separates from the backdrop, whatever colour it is.
function edgeLight(material, colour) {
  if (!material.isMeshStandardMaterial || material.transparent) return;
  material.onBeforeCompile = shader => {
    shader.uniforms.edgeColour = { value: colour };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 edgeColour;')
      .replace('#include <opaque_fragment>', `float edge = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.2);
        outgoingLight += edgeColour * edge * smoothstep(-0.5, 0.7, normal.y + abs(normal.x) * 0.4);
        #include <opaque_fragment>`);
  };
}

export function factionScene(id) {
  if (scenes.has(id)) return scenes.get(id);
  const faction = FACTIONS.find(f => f.id === id);
  const scene = new THREE.Scene();
  scene.environment = environment;
  const pale = faction.ink === 'dark';

  const key = new THREE.DirectionalLight(0xfff0dc, pale ? 1.7 : 2.3);
  key.position.set(2.2, 4.2, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.6, bottom: -1, near: 1, far: 9 });
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
  const rim = new THREE.DirectionalLight(new THREE.Color(faction.accent), 2.2);
  rim.position.set(-3, 2.6, -3);
  const back = new THREE.DirectionalLight(0xffffff, 1.3);
  back.position.set(2.6, 2.2, -3);
  const fill = new THREE.HemisphereLight(0xffffff, new THREE.Color(faction.field[0]), pale ? 0.7 : 1.1);
  const front = new THREE.DirectionalLight(0xffffff, pale ? 0.35 : 0.7);
  front.position.set(-2.4, 1.6, 4);
  scene.add(key, rim, back, fill, front);

  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: floorTexture(), transparent: true, depthWrite: false, opacity: pale ? 0.6 : 1 }));
  contact.rotation.x = -Math.PI / 2;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true;
  scene.add(contact, floor);

  const model = new THREE.Group();
  scene.add(model);
  const update = faction.build(model) || (() => {});
  const edge = new THREE.Color(faction.field[0]).lerp(new THREE.Color(0xffffff), 0.6).multiplyScalar(pale ? 0.3 : 0.55);
  model.traverse(o => [].concat(o.material || []).forEach(m => { if ('envMapIntensity' in m) m.envMapIntensity = pale ? 0.5 : 0.7; edgeLight(m, edge); }));
  const entry = { scene, model, update };
  scenes.set(id, entry);
  return entry;
}

// Backdrop is painted in 2D behind the model, so it always fills the canvas.
function paint(ctx, w, h, faction, cx) {
  const g = ctx.createRadialGradient(w * cx, h * 0.46, 0, w * cx, h * 0.46, Math.max(w, h) * 0.72);
  g.addColorStop(0, faction.field[0]); g.addColorStop(1, faction.field[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

export class Stage {
  // shift: how far right of centre the figure stands, as a fraction of width.
  constructor(canvas, id, { layout = () => ({}) } = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.layout = layout;
    this.yaw = -0.35; this.spin = 0; this.visible = false; this.dirty = true;
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
    setup();
    this.show(id);
    stages.add(this);
    new IntersectionObserver(e => { this.visible = e[e.length - 1].isIntersecting; this.dirty = true; }, { rootMargin: '80px' }).observe(canvas);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();

    let last = null;
    canvas.addEventListener('pointerdown', e => { last = e.clientX; this.held = true; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (last === null) return; this.spin = (e.clientX - last) * 0.009; this.yaw += this.spin; last = e.clientX; this.dirty = true; });
    const release = () => { last = null; this.held = false; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('keydown', e => {
      const d = { ArrowLeft: -0.2, ArrowRight: 0.2 }[e.key];
      if (d) { this.yaw += d; this.dirty = true; e.preventDefault(); }
    });
  }
  show(id) { this.faction = FACTIONS.find(f => f.id === id); this.entry = factionScene(id); this.swap = performance.now(); this.dirty = true; }
  resize() {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, innerWidth < 700 ? 1.75 : 2);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr)); this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.dirty = true;
  }
  draw(now, dt) {
    const { width: w, height: h } = this.canvas, { scene, model, update } = this.entry;
    const { shift = 0, lift = 0, zoom = 1 } = this.layout(w, h);
    if (!this.held) { this.spin *= 0.93; this.yaw += this.spin + (still.matches ? 0 : dt * 0.16); }
    const since = still.matches ? 1 : Math.min(1, (now - this.swap) / 520), ease = 1 - (1 - since) ** 3;
    if (since < 1) this.dirty = true;
    model.rotation.y = this.yaw - (1 - ease) * 1.1;
    update(still.matches ? 1.5 : now / 1000);
    const cam = this.camera, aspect = w / h;
    // Fit about 2.5 units of height, or 1.75 of width on narrow canvases.
    const dist = Math.max(2.5, 1.75 / aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(13))) / zoom;
    cam.aspect = aspect; cam.position.set(0, 1.35, dist); cam.lookAt(0, 1.06, 0);
    cam.setViewOffset(w, h, -shift * w, lift * h, w, h);
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x < w || size.y < h) { renderer.setSize(Math.max(size.x, w), Math.max(size.y, h), false); size.set(renderer.domElement.width, renderer.domElement.height); }
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
    renderer.setClearColor(0, 0);
    renderer.render(scene, cam);
    paint(this.ctx, w, h, this.faction, 0.5 + shift);
    this.ctx.globalAlpha = 0.25 + 0.75 * ease;
    this.ctx.drawImage(renderer.domElement, 0, size.y - h, w, h, 0, 0, w, h);
    this.ctx.globalAlpha = 1;
    this.dirty = this.dirty && since < 1;
  }
}

let before = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - before) / 1000);
  before = now;
  for (const s of stages) if (s.visible && (!still.matches || s.dirty || s.held)) s.draw(now, dt);
}
