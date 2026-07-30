# Pose Motion-Capture

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


This document describes how the `/pose` page receives MediaPipe Pose Landmarker data, transforms
that data, and draws the result over the webcam preview with PixiJS.

Primary references:

- [MediaPipe Pose Landmarker overview](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker)
- [MediaPipe Pose Landmarker Web guide](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/web_js)
- [BlazePose GHUM 3D model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf)

## Runtime configuration

The worker creates `PoseLandmarker` with these fixed feature constraints:

```ts
{
  runningMode: "VIDEO",
  numPoses: 1,
  outputSegmentationMasks: false,
}
```

It also supplies the selected CPU/GPU delegate and the detection, pose-presence, and tracking
confidence thresholds.

The model URL points specifically to the float16 **Pose Landmarker Lite** bundle:

```text
https://storage.googleapis.com/mediapipe-models/pose_landmarker/
pose_landmarker_lite/float16/1/pose_landmarker_lite.task
```

That task bundle contains a 224 × 224 pose detector and a 256 × 256 pose landmarker. The browser
first resizes the camera frame to the selected transfer resolution while keeping the webcam's 4:3
shape. MediaPipe then performs its own model-specific resizing, normalization, and color conversion.

## Data returned by MediaPipe

The installed `@mediapipe/tasks-vision` package exposes the result in this shape:

```ts
class PoseLandmarkerResult {
  // Outer array: detected poses. Inner array: the 33 image-space landmarks.
  readonly landmarks: NormalizedLandmark[][];

  // Same pose and landmark ordering, expressed in metric 3D world coordinates.
  readonly worldLandmarks: Landmark[][];

  // Optional masks. This page disables their creation, so this remains undefined.
  readonly segmentationMasks?: MPMask[];
}

interface NormalizedLandmark {
  // Horizontal image coordinate normalized by input image width.
  x: number;

  // Vertical image coordinate normalized by input image height.
  y: number;

  // Relative depth. Hip midpoint is the origin; smaller is closer to the camera.
  // Its magnitude is approximately on the same scale as normalized x.
  z: number;

  // Estimated likelihood that this body location is visible in the image.
  visibility: number;
}

interface Landmark {
  // Horizontal world coordinate in meters from the hip midpoint.
  x: number;

  // Vertical world coordinate in meters from the hip midpoint.
  y: number;

  // World depth in meters from the hip midpoint; smaller is closer to camera.
  z: number;

  // Estimated likelihood that this body location is visible in the image.
  visibility: number;
}
```

The first array index selects a detected person and the second selects a landmark:

```ts
result.landmarks[poseIndex][landmarkIndex];
result.worldLandmarks[poseIndex][landmarkIndex];
//               │           └─ one of the 33 body locations
//               └─ detected person; this page requests and reads only index 0
```

The official output example also displays a `presence` value for each landmark. Version `0.10.35`
of the JavaScript package does not expose `presence` on its public `NormalizedLandmark` or
`Landmark` TypeScript interfaces, so the application neither assumes nor transfers that field.
Pose-level acceptance is controlled by `minPosePresenceConfidence` before these landmark arrays are
returned.

### Normalized coordinate meanings

- `x = 0` is the input image's left edge and `x = 1` is its right edge.
- `y = 0` is the input image's top edge and `y = 1` is its bottom edge.
- Values can fall outside `[0, 1]` when MediaPipe estimates a body location beyond the frame.
- `z = 0` is approximately the midpoint between the hips.
- A smaller `z` is closer to the camera.
- `visibility` is a probability-like estimate in `[0, 1]`; it is not a guarantee that a point is
  anatomically correct.

### World coordinate meanings

- `x`, `y`, and `z` are measured in meters.
- The origin is the midpoint between the hips.
- World coordinates describe pose relative to the detected body, not an absolute surveyed location
  in the room.
- They are useful for motion analysis and depth-aware rig controls, but the current 2D preview uses
  normalized coordinates so it stays aligned with the webcam image.

## Landmark ID reference

Left and right refer to the **detected person's** left and right, not the viewer's. Mirroring changes
where points appear on the screen but never changes their IDs.

| ID | MediaPipe body location | Practical meaning |
|---:|---|---|
| 0 | Nose | Approximate center/tip of the nose |
| 1 | Left eye, inner | Inner corner area of the subject's left eye |
| 2 | Left eye | Center area of the subject's left eye |
| 3 | Left eye, outer | Outer corner area of the subject's left eye |
| 4 | Right eye, inner | Inner corner area of the subject's right eye |
| 5 | Right eye | Center area of the subject's right eye |
| 6 | Right eye, outer | Outer corner area of the subject's right eye |
| 7 | Left ear | Approximate subject-left ear location |
| 8 | Right ear | Approximate subject-right ear location |
| 9 | Mouth, left | Subject-left corner of the mouth |
| 10 | Mouth, right | Subject-right corner of the mouth |
| 11 | Left shoulder | Subject-left shoulder joint area |
| 12 | Right shoulder | Subject-right shoulder joint area |
| 13 | Left elbow | Subject-left elbow joint area |
| 14 | Right elbow | Subject-right elbow joint area |
| 15 | Left wrist | Subject-left wrist joint area |
| 16 | Right wrist | Subject-right wrist joint area |
| 17 | Left pinky | Subject-left little-finger side of the hand |
| 18 | Right pinky | Subject-right little-finger side of the hand |
| 19 | Left index | Subject-left index-finger side of the hand |
| 20 | Right index | Subject-right index-finger side of the hand |
| 21 | Left thumb | Subject-left thumb side of the hand |
| 22 | Right thumb | Subject-right thumb side of the hand |
| 23 | Left hip | Subject-left hip joint area |
| 24 | Right hip | Subject-right hip joint area |
| 25 | Left knee | Subject-left knee joint area |
| 26 | Right knee | Subject-right knee joint area |
| 27 | Left ankle | Subject-left ankle joint area |
| 28 | Right ankle | Subject-right ankle joint area |
| 29 | Left heel | Back of the subject-left foot |
| 30 | Right heel | Back of the subject-right foot |
| 31 | Left foot index | Forward/toe direction of the subject-left foot |
| 32 | Right foot index | Forward/toe direction of the subject-right foot |

These are model estimates of useful body locations, not medical joint centers. Loose clothing,
occlusion, fast motion, unusual camera angles, and bodies leaving the frame can reduce accuracy.

## Worker transfer format

MediaPipe returns arrays of JavaScript objects. The worker converts each pose into two compact
`Float32Array` buffers so posting the result back to the main thread transfers ownership instead of
cloning a large object graph.

Each landmark occupies four consecutive floats:

```ts
const flattened = new Float32Array([
  landmark0.x,          // flat index 0
  landmark0.y,          // flat index 1
  landmark0.z,          // flat index 2
  landmark0.visibility, // flat index 3

  landmark1.x,          // flat index 4
  landmark1.y,          // flat index 5
  landmark1.z,          // flat index 6
  landmark1.visibility, // flat index 7

  // The same x/y/z/visibility pattern continues through landmark 32.
]);
```

For any landmark ID:

```ts
const offset = landmarkIndex * 4;
const x = flattened[offset];
const y = flattened[offset + 1];
const z = flattened[offset + 2];
const visibility = flattened[offset + 3];
```

The normalized and world arrays use the same record layout. Their coordinate meanings remain
different as described above.

If no person is detected, both transferred arrays are `null`. The UI then hides the cached skeleton
and reports no pose. The worker increments a sequence number for every completed inference,
including results that contain no pose.

## Skeleton connection data

The worker reads `PoseLandmarker.POSE_CONNECTIONS` from the installed MediaPipe package after the
model initializes. Every connection contains two landmark IDs:

```ts
interface Connection {
  start: number;
  end: number;
}
```

It flattens those connections once into:

```ts
const connectionPairs = new Uint16Array([
  start0, end0,
  start1, end1,
  // ...
]);
```

This canonical graph connects the face outline landmarks, shoulder and hip torso edges, both arms,
the small three-point hand shapes, both legs, and each heel-to-foot-index shape. Using MediaPipe's
constant ensures the rendered skeleton follows the selected package version.

## Transformation into preview coordinates

The webcam uses CSS `object-fit: contain`. The Pixi overlay independently calculates the same
contained rectangle so it stays aligned when the panel and video have different aspect ratios.

Given:

```ts
panelWidth
panelHeight
videoWidth
videoHeight
```

the renderer calculates:

```ts
const scale = Math.min(
  panelWidth / videoWidth,
  panelHeight / videoHeight,
);

const renderedWidth = videoWidth * scale;
const renderedHeight = videoHeight * scale;
const offsetX = (panelWidth - renderedWidth) / 2;
const offsetY = (panelHeight - renderedHeight) / 2;
```

The offsets account for letterboxing. Each normalized landmark becomes:

```ts
const displayedNormalizedX = mirrored ? 1 - landmark.x : landmark.x;

const screenX = offsetX + displayedNormalizedX * renderedWidth;
const screenY = offsetY + landmark.y * renderedHeight;
```

Mirroring is applied to the video with CSS and to landmarks with `1 - x`; the landmark data itself
is not mutated. Changing the mirror checkbox reprojects the most recent pose immediately without
waiting for another inference.

The 2D overlay does not project normalized `z` or metric world coordinates. Both depth forms remain
available in the worker result for future animation mapping.

## Approximate head position and orientation

Pose Landmarker does not return a head transformation. The page derives lightweight control signals
from its eleven facial landmarks and documents them as approximate values rather than calibrated
physical angles.

Press **Set neutral baseline** while looking naturally toward the camera. Roll, yaw, and pitch then
become zero and subsequent angles are relative to that frame. Press **Reset neutral baseline** to
replace it. Calibration survives a tracking pause but is cleared when the webcam stops because a
changed camera position invalidates it. Head position is always relative to the current webcam frame
and does not use the neutral baseline.

### Head position

The page finds the normalized image bounds of landmarks 0 through 10 and uses their midpoint as the
head center:

```text
rawCenterX = (minimumFaceX + maximumFaceX) / 2
rawCenterY = (minimumFaceY + maximumFaceY) / 2

displayedCenterX = mirrored ? 1 - rawCenterX : rawCenterX
centerX = (displayedCenterX - 0.5) * 2
centerY = (0.5 - rawCenterY) * 2
```

Both values are clamped to `[-1, 1]`. `(0, 0)` is the center of the displayed webcam, `(1, 1)` is
its top-right corner, and `(-1, -1)` is its bottom-left corner. X therefore follows the mirror
setting from the webpage viewer's perspective, while positive Y points upward.

### Roll, yaw, and pitch

The page averages landmarks 1–3 for one eye, 4–6 for the other eye, and 9–10 for the mouth. X is
multiplied by `videoWidth / videoHeight` before angle calculations so normalized X and Y share the
same image-plane scale. The eyes are ordered from image-left to image-right so anatomical naming
does not introduce a 180° roll:

```text
roll = atan2(imageRightEyeY - imageLeftEyeY, imageRightEyeX - imageLeftEyeX)
relativeRoll = currentRoll - neutralRoll
```

The face points are then rotated by `-roll` around the eye midpoint. Yaw and pitch use
scale-independent ratios:

```text
yawRatio = (noseX - midpoint(leftEarX, rightEarX)) / earSpan
relativeYaw ≈ (currentYawRatio - neutralYawRatio) * 190°

pitchRatio = (noseY - eyeMidpointY) / (mouthY - eyeMidpointY)
relativePitch ≈ (neutralPitchRatio - currentPitchRatio) * 70°
```

Positive yaw means the nose moves camera-right and positive pitch approximates looking upward.
Relative values use light exponential smoothing and are clamped to ±90° roll/yaw and ±60° pitch.
All eleven face landmarks must contain finite values and at least `0.1` visibility; otherwise the
head readout is withheld while the rest of the pose can continue rendering.

The bottom-left Pixi widget rotates its oval for roll, shifts its vertical guide and nose for yaw,
and vertically moves and narrows its horizontal guide for pitch. Left/right widget motion follows
the mirrored preview while numeric angle signs remain in stable, unmirrored camera coordinates.
The widget reuses persistent Pixi objects and renders on demand with the skeleton.

## Pixi rendering

The overlay contains:

- One persistent `Mesh` for all skeleton connections.
- Thirty-three persistent `Graphics` circles for the landmarks.
- One persistent lower-left head-orientation widget.
- No ticker and no per-result display-object creation.

Each skeleton segment is represented by a quad made from two triangles. For a projected connection
from `(x1, y1)` to `(x2, y2)`, the renderer finds a perpendicular normal and offsets both sides by
half the desired line thickness. It writes those four corners into the existing `MeshGeometry`
position buffer and uploads only that buffer.

Landmark circles move by changing their Pixi `position`; their vector geometry is not redrawn.
Subject-left points are green, subject-right points are coral, and the center nose point is yellow.
Marker alpha follows the visibility score.

When either endpoint of a connection has visibility below `0.05`, its line quad collapses to a
degenerate shape. Markers below the same threshold are hidden. This low threshold removes clearly
invalid output while keeping partially occluded limbs visible.

Pixi renders only when:

1. a worker result arrives;
2. the preview is resized;
3. mirror mode changes; or
4. tracking is cleared.

## End-to-end pipeline

```text
Webcam MediaStream
  │
  ├─ HTMLVideoElement shows the local preview
  │
  └─ requestAnimationFrame checks target FPS and back-pressure
       │
       └─ createImageBitmap resizes the current frame
            │
            └─ transferable ImageBitmap enters the module worker
                 │
                 └─ PoseLandmarker.detectForVideo (synchronous in worker)
                      │
                      ├─ first normalized pose: 33 × x/y/z/visibility
                      ├─ first world pose:      33 × x/y/z/visibility
                      └─ no segmentation masks
                           │
                           └─ two transferable Float32Array buffers
                                │
                                ├─ low-frequency React pose-present state
                                ├─ rolling latency output
                                ├─ head-position and neutral-relative angle outputs
                                └─ persistent Pixi skeleton + head-widget updates
```

### Back-pressure

The main thread marks a frame as in flight before creating its `ImageBitmap`. It does not create
another inference frame until the worker returns a result. The maximum inference queue is therefore
one frame. If inference is slower than the requested FPS, frames are skipped rather than queued,
which keeps the visible skeleton close to the live webcam image.

### Timestamps

`detectForVideo` requires monotonically increasing timestamps. The page uses `performance.now()` and
ensures each sent value is at least `0.01` milliseconds greater than the previous value. The
timestamp belongs to the inference step; it does not alter the video's playback clock.

### Cleanup

Stopping pose tracking:

- cancels the capture animation frame;
- sends a dispose request;
- terminates the worker;
- closes MediaPipe task resources;
- clears the Pixi overlay; and
- resets latency, pose-presence, and current head diagnostics.

Stopping the webcam also stops all `MediaStreamTrack` objects and disconnects the video element.
Leaving the page destroys the Pixi application, resize observer, display objects, and GPU buffers.

## Privacy, network access, and limitations

Webcam frames are processed locally and are never uploaded by application code. Starting tracking
does download the pinned MediaPipe WASM runtime and Pose Landmarker Lite model from public CDNs.
Fully offline operation would require self-hosting those assets.

Only one pose is requested. A second person may be ignored or may make the selected pose unstable
when bodies overlap. Segmentation masks are explicitly disabled and never transferred or rendered.
The Lite model favors speed over the higher accuracy of the Full and Heavy variants. Its sparse face
landmarks can drift with expression, occlusion, distance, and camera perspective, so head yaw and
pitch are best treated as neutral-relative animation controls rather than physical measurements.
