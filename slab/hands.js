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
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: FILES.model, delegate }, runningMode: 'VIDEO', numHands: 2,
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
          image, world: seen.worldLandmarks[i],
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
