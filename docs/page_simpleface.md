# Simple Face Motion-Capture

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


The `/simpleface` page runs MediaPipe Face Detector with the float16
[BlazeFace short-range model](https://developers.google.com/edge/mediapipe/solutions/vision/face_detector#blazeface_short-range).
It is intended for prominently displayed, mostly front-facing faces near a webcam. It does not
identify people and should not be used for surveillance or identity recognition.

The implementation uses `@mediapipe/tasks-vision` 0.10.35 and pins version 1 of the short-range
model. Both the MediaPipe WASM runtime and model are downloaded when detection starts. Webcam
frames and detection results otherwise remain inside the browser.

## MediaPipe input and output

The page sends an `ImageBitmap` resized to the model's native 128 × 128 input. MediaPipe handles
the remaining RGB conversion, normalization, and model preprocessing. Each frame is passed to
`FaceDetector.detectForVideo(frame, timestampMilliseconds)`.

The returned `FaceDetectorResult` has this TypeScript shape:

```ts
interface FaceDetectorResult {
  detections: Detection[];
}

interface Detection {
  // Usually one "face" category. Its score is the detector confidence.
  categories: Category[];

  // Pixel coordinates in the 128 × 128 inference image.
  // MediaPipe marks this optional, although BlazeFace normally supplies it.
  boundingBox?: BoundingBox;

  // Six feature points. Their x/y coordinates are normalized to the input image.
  keypoints: NormalizedKeypoint[];
}

interface Category {
  index: number;
  score: number;
  categoryName: string;
  displayName: string;
}

interface BoundingBox {
  originX: number;
  originY: number;
  width: number;
  height: number;

  // Clockwise degrees around the original box's top-left corner.
  // BlazeFace short-range returns an axis-aligned face box in normal use.
  angle: number;
}

interface NormalizedKeypoint {
  x: number;
  y: number;
  label?: string;
  score?: number;
}
```

The normalized coordinate origin is the inference image's top-left. `x` grows to the right and
`y` grows downward. Values usually fall in `[0, 1]`, but consumers should tolerate small
out-of-frame values.

### The six keypoints

BlazeFace returns keypoints in this fixed order. Left and right use the observer's point of view,
matching the model card rather than the detected person's anatomical left and right.

| Index | Name in this project | Meaning | Preview color |
| ---: | --- | --- | --- |
| 0 | `leftEye` | Approximate center of the eye on the viewer's left | Green |
| 1 | `rightEye` | Approximate center of the eye on the viewer's right | Red |
| 2 | `noseTip` | Approximate tip/center of the nose | Cyan |
| 3 | `mouth` | Approximate center of the mouth | Amber |
| 4 | `leftTragion` | Point near the ear canal on the viewer's left | Lime |
| 5 | `rightTragion` | Point near the ear canal on the viewer's right | Magenta |

These are approximate detector features, not a dense deformable face mesh. The tragion points in
particular can be less stable when an ear is occluded or the head turns away from the camera.

## Worker transfer format

MediaPipe inference is synchronous on the web. The page therefore runs it in
`src/workers/faceDetector.worker.ts`, then converts object-heavy results to a transferable
`Float32Array`. Each complete face occupies 18 floats:

| Offset | Field | Transformation |
| ---: | --- | --- |
| 0 | box `x` | `originX / inferenceWidth` |
| 1 | box `y` | `originY / inferenceHeight` |
| 2 | box width | `width / inferenceWidth` |
| 3 | box height | `height / inferenceHeight` |
| 4 | box angle | Copied in clockwise degrees |
| 5 | confidence | `categories[0].score`, or zero if absent |
| 6–7 | left eye `x, y` | Already normalized |
| 8–9 | right eye `x, y` | Already normalized |
| 10–11 | nose tip `x, y` | Already normalized |
| 12–13 | mouth `x, y` | Already normalized |
| 14–15 | left tragion `x, y` | Already normalized |
| 16–17 | right tragion `x, y` | Already normalized |

A MediaPipe detection without a bounding box or all six points is omitted rather than transferring
a partial record. The main thread derives the face count as `buffer.length / 18`.

## Coordinate transformation

The webcam video uses CSS `object-fit: contain`, so its visible content may be letterboxed inside
the preview panel. Pixi has to reproduce that exact contained rectangle before it can place an
overlay:

```text
scale = min(stageWidth / videoWidth, stageHeight / videoHeight)
renderedWidth = videoWidth * scale
renderedHeight = videoHeight * scale
offsetX = (stageWidth - renderedWidth) / 2
offsetY = (stageHeight - renderedHeight) / 2
```

An unmirrored normalized point is then projected as:

```text
stageX = offsetX + normalizedX * renderedWidth
stageY = offsetY + normalizedY * renderedHeight
```

When mirroring is enabled, the HTML video uses `scaleX(-1)` and Pixi mirrors normalized X around
the same contained video rectangle:

```text
pointX = 1 - normalizedX
boxX = 1 - normalizedBoxX - normalizedBoxWidth
```

Subtracting the box width is important: mirroring a box's left edge alone would move the box to the
wrong side of the face. Y, width, and height do not change.

The renderer displays the bounding box as four reusable white-texture sprites and each keypoint as
a reusable, tinted `Graphics` circle. New scene objects are allocated only when a result exceeds
the largest face count seen so far. Normal frames update positions, sizes, visibility, and the
existing Pixi render surface without rebuilding geometry or storing every result in React state.

## Approximate head pose

The page derives a lightweight pose signal for the largest detected face. BlazeFace does not return
a 3D transform, camera calibration, or depth. The BlazeFace paper describes its six points as enough
to estimate face rotation for crop alignment, but yaw and pitch on this page remain intentionally
rough 2D approximations.

Press **Set neutral baseline** while looking naturally toward the camera. The current angles become
zero, and subsequent angles are reported relative to that frame. Head center always remains relative
to the webcam frame rather than the baseline. Press **Reset neutral baseline** at any time to replace
the angle reference. Calibration is retained when detection is paused, but cleared when the webcam
stops because changing camera position invalidates the reference.

### Primary face and center

When multiple faces exist, the face with the largest bounding-box area drives pose. Every face still
gets a box and six points.

Head center is the primary box center:

```text
rawCenterX = boxX + boxWidth / 2
rawCenterY = boxY + boxHeight / 2

displayedCenterX = mirrored ? 1 - rawCenterX : rawCenterX
centerX = (displayedCenterX - 0.5) * 2
centerY = (0.5 - rawCenterY) * 2
```

Both reported coordinates are clamped to `[-1, 1]`. `(0, 0)` is the center of the displayed webcam;
`(1, 1)` is its top-right corner and `(-1, -1)` is its bottom-left corner. X follows the mirrored or
unmirrored preview so the signs always match the browser viewer's perspective. Y points upward
instead of following the source image's downward-positive pixel axis.

### Roll

Normalized X is first multiplied by `videoWidth / videoHeight` so X and Y use the same image-plane
scale. Roll is then the eye-line angle:

```text
roll = atan2(rightEyeY - leftEyeY, rightEyeX - leftEyeX)
relativeRoll = currentRoll - neutralRoll
```

Positive roll is clockwise in the unmirrored camera input.

### Yaw

All six points are rotated by `-roll` around the eye midpoint so head tilt does not leak into yaw.
The levelled nose displacement is normalized by the tragion span:

```text
yawRatio = (noseX - midpoint(leftTragionX, rightTragionX)) / tragionSpan
relativeYaw ≈ (currentYawRatio - neutralYawRatio) * 190°
```

Positive yaw means the nose moved camera-right. The scale factor is a conservative control mapping,
not a recovered physical camera angle.

### Pitch

Pitch uses the levelled vertical position of the nose inside the eye-to-mouth span:

```text
pitchRatio = (noseY - eyeMidpointY) / (mouthY - eyeMidpointY)
relativePitch ≈ (neutralPitchRatio - currentPitchRatio) * 70°
```

Positive pitch approximates looking upward. As with yaw, the result is a baseline-relative
degree-like control value rather than an absolute 3D measurement.

Relative values use light exponential smoothing and are clamped to ±90° roll/yaw and ±60° pitch.
The bottom-left Pixi widget rotates its oval for roll, shifts its vertical guide for yaw, and shifts
its horizontal guide and nose marker much farther for pitch. The pitch guide also narrows and the
head outline compresses slightly as pitch magnitude increases. A non-linear visual response gives
small and medium pitch values more screen travel while retaining the full ±60° direction range. Its
left/right movement follows the mirrored preview while numeric angle signs remain in stable,
unmirrored camera coordinates.

## End-to-end pipeline

1. The user explicitly starts the webcam. `getUserMedia()` requests the chosen device and capture
   resolution, and the `<video>` element displays the local stream.
2. Starting detection creates a module worker. The worker downloads the pinned MediaPipe WASM
   files and BlazeFace short-range model, then initializes `FaceDetector` in `VIDEO` mode with the
   selected delegate and thresholds.
3. The main thread samples new video frames at the selected target rate. `createImageBitmap()`
   resizes each sample to 128 × 128 before transferring ownership to the worker.
4. Strict back-pressure permits only one frame in flight. A new frame is not captured until the
   worker returns the previous result, preventing a growing queue and delayed overlays.
5. The worker calls synchronous `detectForVideo()`, normalizes bounding boxes, packs every complete
   face into the 18-float format, and transfers the buffer back.
6. The session selects the largest face, derives aspect-corrected pose signals, applies the optional
   neutral baseline and smoothing, and writes metrics directly to output elements without a
   per-frame React render.
7. Pixi calculates the contained video viewport, applies optional mirroring, moves the box sides,
   six colored points, and calibrated pose widget, then renders one frame on demand.
8. Stopping detection terminates the worker and clears overlays while leaving the webcam preview
   available. Stopping the webcam also stops every owned media track. Unmounting the page performs
   both cleanups and destroys the Pixi application.

## Controls and limitations

- `Detection confidence` rejects results below the selected model score.
- `Overlap suppression` controls non-maximum suppression. Higher values allow more overlapping
  candidates to remain separate; lower values suppress overlap more aggressively.
- The CPU delegate is the default because this compact model can be faster there and avoids taking
  a graphics context from the preview. GPU remains available for browser/device-specific testing.
- The short-range model is designed around a 128 × 128 input and relatively large, near,
  front-facing faces. Distance, strong rotation, poor light, motion blur, overlap, and occlusion can
  reduce accuracy or increase jitter.
- The detector provides no depth, true 3D head pose, identity, dense contours, or expression
  coefficients. Yaw and pitch are neutral-relative 2D heuristics and can drift with expression,
  occlusion, perspective, or unreliable tragion points. Use `/facemesh` when dense landmarks are
  required.

## Primary references

- [MediaPipe Face Detector overview](https://developers.google.com/edge/mediapipe/solutions/vision/face_detector)
- [MediaPipe Face Detector web guide](https://developers.google.com/edge/mediapipe/solutions/vision/face_detector/web_js)
- [BlazeFace short-range model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf)
- [BlazeFace paper](https://arxiv.org/abs/1907.05047)
