# Blendshape Motion-Capture

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


This document describes how the `/blendshapes` page receives MediaPipe Face Landmarker data,
normalizes the 52 Blendshape V2 expression coefficients, and presents them beside a live PixiJS
face-mesh preview.

Primary references:

- [MediaPipe Face Landmarker overview](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker)
- [MediaPipe Face Landmarker Web guide](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js)
- [MediaPipe Blendshape V2 model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf)

## Runtime configuration

The dedicated worker creates `FaceLandmarker` with these fixed feature constraints:

```ts
{
  runningMode: "VIDEO",
  numFaces: 1,
  outputFaceBlendshapes: true,
  outputFacialTransformationMatrixes: false,
}
```

It also supplies the selected CPU/GPU delegate and detection, face-presence, and tracking
confidence thresholds. `numFaces: 1` is both the TODO's single-person constraint and the mode in
which MediaPipe applies smoothing between video frames.

The page uses the pinned `@mediapipe/tasks-vision` version `0.10.35`, its matching WASM runtime, and
the float16 Face Landmarker task bundle:

```text
https://storage.googleapis.com/mediapipe-models/face_landmarker/
face_landmarker/float16/1/face_landmarker.task
```

The bundle performs face detection, predicts the face mesh, and then uses a subset of those
landmarks for blendshape estimation. The Blendshape V2 model card describes an internal input of
146 landmarks selected from the 478-point FaceMesh result and an output of 52 float coefficients in
the `[0, 1]` range. The app does not manually select or transform those 146 points; the task bundle
owns that internal model pipeline.

## Data returned by MediaPipe

The installed JavaScript package exposes this result structure:

```ts
interface FaceLandmarkerResult {
  // Outer index: detected face. Inner index: one normalized x/y/z facial point.
  faceLandmarks: NormalizedLandmark[][];

  // One classification head for each detected face when outputFaceBlendshapes is enabled.
  faceBlendshapes: Classifications[];

  // Optional face-effect matrices. The page disables these, so this is empty.
  facialTransformationMatrixes: Matrix[];
}

interface NormalizedLandmark {
  // Horizontal image coordinate normalized by input width.
  x: number;

  // Vertical image coordinate normalized by input height.
  y: number;

  // Relative depth; smaller values are closer to the camera.
  z: number;

  // Optional likelihood that the point is visible. The face preview does not consume it.
  visibility?: number;
}

interface Classifications {
  // The model labels and their scores, normally sorted from highest score to lowest.
  categories: Category[];

  // Index of the classifier output head. Face blendshapes use one head per detected face.
  headIndex: number;

  // Metadata name for that output head, or an empty string when no name is provided.
  headName: string;
}

interface Category {
  // Blendshape coefficient in the model's documented [0, 1] range.
  score: number;

  // Position of this category in the model label metadata.
  index: number;

  // Stable machine label, such as "jawOpen" or "mouthSmileLeft".
  categoryName: string;

  // Optional localized presentation label; commonly empty for this model.
  displayName: string;
}
```

Only array index `0` is read because the worker requests one face:

```ts
const previewLandmarks = result.faceLandmarks[0];
const expressionCategories = result.faceBlendshapes[0]?.categories;
```

The coefficient scores are independent expression activations. Several can be high at the same
time, and they do not need to add to `1`. The highlight threshold is a local display choice, not a
second model confidence threshold.

### Auxiliary neutral category

Some MediaPipe surfaces expose a neutral classification named `_neutral` in addition to the 52
named expression targets. The TODO and Blendshape V2 model card specify the 52 expression
coefficients, so this page ignores `_neutral` and any other unknown future category. It does not
infer or synthesize a replacement neutral score.

## The 52 displayed coefficients

“Left” and “right” refer to the **detected person's** sides. Mirroring changes where the face mesh
appears on screen but never swaps category names or score-array positions. The meanings below are
practical descriptions of the model targets, not measurements of individual muscles.

### Brows

| Name | Practical meaning |
|---|---|
| `browDownLeft` | Subject-left brow pulled downward |
| `browDownRight` | Subject-right brow pulled downward |
| `browInnerUp` | Inner brow area raised |
| `browOuterUpLeft` | Outer subject-left brow raised |
| `browOuterUpRight` | Outer subject-right brow raised |

### Eyes

| Name | Practical meaning |
|---|---|
| `eyeBlinkLeft` | Subject-left eyelid closed or blinking |
| `eyeBlinkRight` | Subject-right eyelid closed or blinking |
| `eyeLookDownLeft` | Subject-left eye looking down |
| `eyeLookDownRight` | Subject-right eye looking down |
| `eyeLookInLeft` | Subject-left eye looking inward toward the nose |
| `eyeLookInRight` | Subject-right eye looking inward toward the nose |
| `eyeLookOutLeft` | Subject-left eye looking outward away from the nose |
| `eyeLookOutRight` | Subject-right eye looking outward away from the nose |
| `eyeLookUpLeft` | Subject-left eye looking up |
| `eyeLookUpRight` | Subject-right eye looking up |
| `eyeSquintLeft` | Subject-left eye/cheek area squinting |
| `eyeSquintRight` | Subject-right eye/cheek area squinting |
| `eyeWideLeft` | Subject-left eye opened wider |
| `eyeWideRight` | Subject-right eye opened wider |

### Cheeks and nose

| Name | Practical meaning |
|---|---|
| `cheekPuff` | Cheeks inflated or puffed |
| `cheekSquintLeft` | Subject-left cheek raised or compressed toward the eye |
| `cheekSquintRight` | Subject-right cheek raised or compressed toward the eye |
| `noseSneerLeft` | Subject-left side of the nose raised/sneering |
| `noseSneerRight` | Subject-right side of the nose raised/sneering |

### Jaw

| Name | Practical meaning |
|---|---|
| `jawForward` | Jaw moved forward |
| `jawLeft` | Jaw moved toward the subject's left |
| `jawOpen` | Jaw lowered/opened |
| `jawRight` | Jaw moved toward the subject's right |

### Mouth form

| Name | Practical meaning |
|---|---|
| `mouthClose` | Lips closing while the jaw may remain open |
| `mouthFunnel` | Lips narrowed into a forward funnel |
| `mouthPucker` | Lips pursed or puckered |
| `mouthRollLower` | Lower lip rolled inward |
| `mouthRollUpper` | Upper lip rolled inward |
| `mouthShrugLower` | Lower lip pushed or shrugged |
| `mouthShrugUpper` | Upper lip pushed or shrugged |
| `tongueOut` | Tongue protruding from the mouth |

### Mouth sides

| Name | Practical meaning |
|---|---|
| `mouthDimpleLeft` | Subject-left mouth corner tightened into a dimple |
| `mouthDimpleRight` | Subject-right mouth corner tightened into a dimple |
| `mouthFrownLeft` | Subject-left mouth corner pulled downward |
| `mouthFrownRight` | Subject-right mouth corner pulled downward |
| `mouthLeft` | Mouth shifted toward the subject's left |
| `mouthLowerDownLeft` | Subject-left lower lip pulled downward |
| `mouthLowerDownRight` | Subject-right lower lip pulled downward |
| `mouthPressLeft` | Subject-left lips pressed together |
| `mouthPressRight` | Subject-right lips pressed together |
| `mouthRight` | Mouth shifted toward the subject's right |
| `mouthSmileLeft` | Subject-left mouth corner raised into a smile |
| `mouthSmileRight` | Subject-right mouth corner raised into a smile |
| `mouthStretchLeft` | Subject-left mouth corner stretched sideways |
| `mouthStretchRight` | Subject-right mouth corner stretched sideways |
| `mouthUpperUpLeft` | Subject-left upper lip raised |
| `mouthUpperUpRight` | Subject-right upper lip raised |

## Transformation and transfer format

MediaPipe can return its categories in score order, so array position is not treated as a stable
identity. `normalizeBlendshapeCategories` maps every object by `categoryName` into the canonical
model-card order stored in `blendshapeNames`.

The transformation follows these rules:

1. Allocate a 52-element `Float32Array`, initially filled with zero.
2. Look up each returned `categoryName` in the canonical name-to-index map.
3. Ignore `_neutral` and other unknown names.
4. Replace non-finite scores with zero and clamp finite scores to `[0, 1]`.
5. Leave any omitted expected category at zero.

The resulting transfer array has this shape:

```ts
const scores = new Float32Array([
  browDownLeft,       // index 0
  browDownRight,      // index 1
  browInnerUp,        // index 2
  // ...
  noseSneerRight,     // index 50
  tongueOut,          // index 51
]);
```

Use the shared catalog rather than hard-coding a numeric index:

```ts
const jawOpen = scores[getBlendshapeIndex("jawOpen")];
```

The worker also flattens the first face's preview landmarks into repeating `x/y/z` records:

```ts
const landmarks = new Float32Array([
  landmark0.x,
  landmark0.y,
  landmark0.z,
  landmark1.x,
  landmark1.y,
  landmark1.z,
  // ...
]);
```

Both typed-array buffers are transferred to the main thread, not cloned. A result contains `null`
for its blendshape array or landmark array when MediaPipe did not return that part of a face. The
sequence counter still advances for every completed inference.

## Webcam-to-rendered-data pipeline

1. The user starts the webcam. `getUserMedia` creates a local `MediaStream`, which is attached to
   the page's `<video>` element.
2. Starting motion capture creates an ES-module worker and loads the pinned MediaPipe WASM runtime
   plus the float16 Face Landmarker task.
3. A `requestAnimationFrame` loop observes the chosen target inference rate. It skips duplicate
   video times and refuses to capture when one frame is already in flight.
4. `createImageBitmap` resizes the current webcam frame to the selected inference transfer
   resolution and transfers ownership of that bitmap to the worker.
5. The worker calls synchronous `detectForVideo`. Keeping that call in the worker prevents model
   execution from blocking React, layout, or input on the main thread.
6. The worker reads only detected-face index `0`, normalizes the categories into 52 ordered scores,
   flattens the face landmarks, closes the input bitmap, and transfers the two result buffers back.
7. The session hook releases frame back-pressure and updates rolling one-second latency.
8. Landmark coordinates go directly into the existing persistent Pixi mesh buffers. Pixi renders
   only on a result, resize, mirror change, or clear; it does not run an idle ticker.
9. Scores go directly into the 52 stable `<meter>` and `<output>` elements. React state is reserved
   for controls and low-frequency lifecycle changes rather than one component render per model
   result.
10. The current threshold toggles the highlighted row style and detected count. Changing it
    immediately re-evaluates the latest cached scores without restarting inference.

Stopping motion capture cancels the animation-frame loop, terminates the worker, clears Pixi and all
52 readings, and keeps the webcam preview alive. Stopping the webcam also stops every owned media
track and clears the video element.

## Interpretation and limitations

- These values are model estimates intended for expression-driven AR and avatar control, not
  medical, identity, or emotion diagnoses.
- Low light, motion blur, occlusion, partial faces, extreme head turns, and distant faces can cause
  noisy or jittering coefficients because blendshape quality depends on the upstream face
  landmarks.
- The model card targets front-facing, selfie-style monocular video. It reports degradation when
  the face turns more than roughly 80 degrees, less than half of the face is visible, or the face
  crop is too small for reliable model input.
- Left and right labels remain subject-relative even when the user enables a mirrored preview.
- The model and WASM assets are remotely downloaded when capture starts. Fully offline capture
  would require self-hosting those pinned assets.
