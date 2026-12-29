// Webcam to hand joints. This is the only file that knows about the camera. To use another
// source, hand `onFrame` the same shape: [{ side, image: 21 joints, world: 21 joints }].
//
// Pinned on purpose: later tasks-vision releases (1.5.0, for one) report usage figures to
// Google. This one has no reporting code, so nothing at all leaves the page.
const VERSION = '0.10.21';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const FILES = {
  loader: `${CDN}/wasm/vision_wasm_internal.js`,
  binary: `${CDN}/wasm/vision_wasm_internal.wasm`,
  model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  ...globalThis.SLAB_FILES,
};

let landmarker = null;

async function prepare() {
  if (landmarker) return landmarker;
  const { HandLandmarker } = await import('@mediapipe/tasks-vision');
  const files = { wasmLoaderPath: FILES.loader, wasmBinaryPath: FILES.binary };
  // Some hosts will not serve a raw model file, so a page may supply its bytes itself.
  const model = FILES.modelBytes ? { modelAssetBuffer: await FILES.modelBytes() } : { modelAssetPath: FILES.model };
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { ...model, delegate }, runningMode: 'VIDEO', numHands: 2,
  });
  try { landmarker = await make('GPU'); } catch { landmarker = await make('CPU'); }
  return landmarker;
}

export async function startCamera(video, onFrame, onEnd) {
  // Ask for the camera first: the browser only allows it straight after a click.
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  let live = true; let last = -1; let before = performance.now();
  const stop = () => { live = false; stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
  try {
    video.srcObject = stream;
    await video.play();
    const tracker = await prepare();
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (live) { stop(); onEnd(); } });
    const tick = () => {
      if (!live) return;
      if (video.currentTime !== last && video.readyState >= 2) {
        last = video.currentTime;
        const now = performance.now();
        const seen = tracker.detectForVideo(video, now);
        const frame = seen.landmarks.map((image, i) => ({
          side: seen.handedness[i][0].categoryName.toLowerCase(), score: seen.handedness[i][0].score,
          image, world: seen.worldLandmarks[i], aspect: video.videoWidth / video.videoHeight,
        }));
        // Two hands can both be called "right" for a moment. Trust the surer one.
        if (frame.length === 2 && frame[0].side === frame[1].side) {
          const unsure = frame[0].score < frame[1].score ? frame[0] : frame[1];
          unsure.side = unsure.side === 'left' ? 'right' : 'left';
        }
        onFrame(frame, Math.min((now - before) / 1000, 0.1));
        before = now;
      }
      requestAnimationFrame(tick);
    };
    tick();
  } catch (e) { stop(); throw e; }
  return stop;
}

const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20]];
export function drawHands(canvas, frame, helper, helping) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (const { side, image } of frame) {
    g.strokeStyle = g.fillStyle = helping && side === helper ? '#38d6ee' : '#ff9a4a';
    g.lineWidth = 3;
    for (const line of BONES) {
      g.beginPath();
      line.forEach((j, i) => g[i ? 'lineTo' : 'moveTo']((1 - image[j].x) * canvas.width, image[j].y * canvas.height));
      g.stroke();
    }
    for (const j of [4, 8, 12, 16, 20]) { g.beginPath(); g.arc((1 - image[j].x) * canvas.width, image[j].y * canvas.height, 4, 0, 7); g.fill(); }
  }
}

// The big hands on the stage: a glove at each cursor, so people can see what is being picked up.
// `states` come from HandReader, `at(side)` says where that hand's cursor is, in pixels.
export function drawGloves(canvas, states, frame, at, look) {
  const ratio = Math.min(devicePixelRatio, 2); const { clientWidth: w, clientHeight: h } = canvas;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = w * ratio; canvas.height = h * ratio; }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = g.lineJoin = 'round';
  for (const { side, image, aspect } of frame) {
    const s = states[side]; if (!s) continue;
    const [cx, cy] = at(side); const scale = h * 1.05;
    const p = image.map((j) => [cx - (j.x - s.anchor.x) * scale * (aspect || 4 / 3), cy + (j.y - s.anchor.y) * scale]);
    const palm = Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]);
    const { colour, holding, names } = look(side);
    const path = (line) => { g.beginPath(); line.forEach((j, i) => g[i ? 'lineTo' : 'moveTo'](...p[j])); };
    // One flat shape in one pass each, so overlapping fingers do not show darker patches.
    g.strokeStyle = g.fillStyle = '#15131c'; g.lineWidth = palm * 0.3 + 6;
    const skin = () => { for (const line of BONES) { path(line); g.stroke(); } path([0, 1, 5, 9, 13, 17]); g.closePath(); g.fill(); g.stroke(); };
    skin(); g.strokeStyle = g.fillStyle = holding ? colour : '#f1ece4'; g.lineWidth = palm * 0.3; skin();
    g.strokeStyle = '#15131c'; g.lineWidth = Math.max(2, palm * 0.035);
    for (const line of BONES) { path(line); g.stroke(); }
    const pinch = { 'pinch-index': 8, 'pinch-middle': 12, 'pinch-ring': 16, 'pinch-pinky': 20 }[s.gesture];
    if (pinch) { g.strokeStyle = colour; g.lineWidth = palm * 0.16; path([4, pinch]); g.stroke(); }
    for (const j of [4, 8, 12, 16, 20]) {
      g.fillStyle = j === pinch || (pinch && j === 4) ? '#15131c' : colour;
      g.beginPath(); g.arc(...p[j], palm * 0.1, 0, 7); g.fill();
    }
    // What each pinch does, written past the fingertip it belongs to.
    g.font = "15px 'Share Tech Mono', monospace"; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [k, [j, name]] of (names || []).entries()) {
      if (pinch && j !== pinch) continue;
      const [dx, dy] = [p[j][0] - p[j - 2][0], p[j][1] - p[j - 2][1]]; const len = Math.hypot(dx, dy) || 1; const off = palm * 0.2 + 16 + (pinch ? 0 : k * 19); // stepped, so names never overlap
      const [x, y] = [p[j][0] + (dx / len) * off, p[j][1] + (dy / len) * off - (pinch ? 14 : 0)];
      g.strokeStyle = '#15131c'; g.lineWidth = 6; g.strokeText(name, x, y); g.fillStyle = '#ffffff'; g.fillText(name, x, y);
    }
  }
}
