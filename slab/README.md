# The Slab

3D modelling in the browser with your hands, your voice or a mouse. No build step.

    python3 -m http.server     # then open http://localhost:8000/slab/
    node --test slab/tests/slab.test.mjs

| File | Job |
| --- | --- |
| `hands.js` | Webcam to hand joints. The only file that knows about the camera, so WebXR hands could replace it. |
| `gestures.js` | Joints to gestures: pinches, poses, two hands, fine control. |
| `bindings.js` | What each gesture does: the two styles and people's saved changes. |
| `voice.js` | Spoken or typed words to commands. |
| `clay.js` | Pull, puff, dent, smooth, and finding a model's separate pieces. |
| `stage.js` | The 3D scene, and everything that can be done to it. |
| `libraries.js` | The ranked model and tool lists. Edit the order here. |

**Privacy.** Camera pictures are read on the device and never sent. Hand tracking is pinned to
`@mediapipe/tasks-vision` 0.10.21 because later releases (checked: 1.5.0) send usage figures to Google.
Voice uses the browser's own speech service, which may send sound to its maker.

**Pinching.** Judged by how close the fingertips look in the picture, not by 3D depth, which webcams get wrong.
The main pinch counts on its first frame. “Pinch: strict to easy” on the page, or saying “easier pinch”, changes how close is close enough.

**Limits.** Little-finger and ring-finger pinches are the hardest for a webcam to see. Models that move
can be puppeted straight away, but have to be broken apart before they can be sculpted. Compressed GLB files (Draco, Meshopt) don't open yet.

**Credits.** Idea: [3D Model Playground](https://github.com/collidingScopes/3d-model-playground) (MIT).
Gesture ideas: [Tekton](https://github.com/yonko2/Tekton) (Apache 2.0). No code was copied from either.
Libraries: three.js (MIT), MediaPipe (Apache 2.0). `models/robot.glb`: Tomás Laulhé (Quaternius), changes by Don McCurdy, CC0.
`models/fox.glb`: PixelMannen, CC0; rigging and animation by tomkranis, glTF by @AsoboStudio and @scurest, both CC-BY 4.0.
