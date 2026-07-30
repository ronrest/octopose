# Face Mesh Motion-Capture with Calculated Expression Values

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


The `/facemeshCalc` page turns one MediaPipe Face Landmarker result into nine small, explainable
control values. It uses the landmark-only model configuration: no blendshape classifications,
second expression model, transformation matrices, or multi-person processing are enabled.

The page is independent from `/facemesh`: it owns its React session, worker protocol, module worker,
camera lifecycle, calibration state, and tests. The worker runs Face Landmarker, while the
sub-millisecond fixed-cost values publish inline after the next capture callback has been rearmed.
Its Pixi renderer is a separate class instance with separate GPU buffers. Existing motion-capture
pages are not changed when this page starts or stops.

## Public calculated data

The latest valid calculation is stored as this TypeScript-shaped object:

```ts
interface FacemeshCalculatedValues {
  eyes: {
    open: {
      left: number;
      right: number;
    };
    gaze: {
      horizontal: number;
      vertical: number;
    };
  };
  eyebrows: {
    open: {
      left: number;
      right: number;
    };
  };
  mouth: {
    width: number;
    open: number;
    smiling: number;
  };
}
```

Left and right are the tracked person's anatomical sides. Therefore, their left eye usually appears
on the right side of an unmirrored image.

| Value | Neutral/range contract |
| --- | --- |
| `eyes.open.left/right` | `0` is closed, `1` is the captured rest aperture relative to iris height, and values above `1` are proportionally wider than rest; clamped to `[0, 3]`. |
| `eyes.gaze.horizontal` | Baseline-centered `[-1, 1]` with a `2.4×` sensitivity factor; `-1` is viewer-left and `1` is viewer-right in the displayed preview. Mirroring flips this value. |
| `eyes.gaze.vertical` | Baseline-centered `[-1, 1]`; `-1` is down and `1` is up. |
| `eyebrows.open.left/right` | Signed, pitch-stable lift from rest in calibrated iris-height units with a `1.4×` sensitivity factor. `0` is rest, positive is raised, and negative is lowered; clamped to `[-3, 6]`. |
| `mouth.width` | `0` means coincident corners, `1` is rest width, and values above `1` are wider than rest; clamped to `[0, 3]`. |
| `mouth.open` | The inner-lip gap divided by rest-pose mouth width, with a `1.4×` sensitivity factor. `0` is closed; clamped to `[0, 3]`. |
| `mouth.smiling` | A geometric smile likelihood in `[0, 1]`, not a model probability. |

Values are absent until the user captures a rest pose. If the face is subsequently lost, the saved
baseline remains but the live values are cleared. Stopping motion capture also retains the baseline;
stopping the webcam clears it because the camera, person, or image aspect may change.

## MediaPipe input and result structure

The page pins `@mediapipe/tasks-vision` 0.10.35 and the float16 Face Landmarker task. It creates the
landmarker with:

```ts
{
  runningMode: "VIDEO",
  numFaces: 1,
  outputFaceBlendshapes: false,
  outputFacialTransformationMatrixes: false
}
```

The confidence thresholds and CPU/GPU delegate come from the page controls.

`detectForVideo()` returns a `FaceLandmarkerResult`:

```ts
interface FaceLandmarkerResult {
  faceLandmarks: NormalizedLandmark[][];
  faceBlendshapes: Classifications[];
  facialTransformationMatrixes: Matrix[];
}

interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}
```

- `faceLandmarks` is an outer array of detected faces and an inner ordered array of points for each
  face. This page requests one face and reads only `faceLandmarks[0]`.
- `x` is horizontal image position normalized by image width. Zero is image-left.
- `y` is vertical image position normalized by image height. Zero is image-top.
- `z` is relative depth. Smaller values are closer to the camera, and its magnitude is approximately
  on the same scale as `x`. It is not an absolute metric distance.
- `visibility` exists in MediaPipe's common landmark interface, but Face Landmarker does not provide
  a useful per-point visibility contract for these heuristics. It is neither transferred nor used.
- `faceBlendshapes` is empty because blendshape output is explicitly disabled.
- `facialTransformationMatrixes` is empty because matrix output is explicitly disabled.

The current task produces 478 ordered coordinates: the dense face mesh occupies indices `0–467`;
iris center/ring data occupies `468–477`. The implementation uses right-iris center `468`, ring
`469–472`, left-iris center `473`, and ring `474–477`. The official MediaPipe Iris documentation
describes these as 468 face points plus 10 appended iris points. MediaPipe also cautions that iris
tracking does not itself infer where somebody is looking; this page's gaze values are deliberately
simple relative-position heuristics.

Primary references:

- [Face Landmarker result API](https://ai.google.dev/edge/api/mediapipe/python/mp/tasks/vision/FaceLandmarkerResult)
- [MediaPipe Face Mesh coordinates and pipeline](https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/face_mesh.md)
- [MediaPipe Iris output and limitations](https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/iris.md)

## Worker transfer formats

MediaPipe's browser video inference call is synchronous, so the page runs it in
`facemeshCalcLandmarker.worker.ts`.

The page sends:

```ts
type FacemeshCalcWorkerRequest =
  | { type: "initialize"; configuration: FaceLandmarkerConfiguration }
  | { type: "infer"; frame: ImageBitmap; timestampMilliseconds: number }
  | { type: "dispose" };
```

The worker returns:

```ts
type FacemeshCalcWorkerResponse =
  | { type: "ready"; connectors: FaceConnectorSet[] }
  | {
      type: "result";
      landmarkPackingMilliseconds: number;
      landmarks: Float32Array | null;
      latencyMilliseconds: number;
      modelMilliseconds: number;
      sequence: number;
    }
  | { type: "error"; message: string };
```

Each landmark becomes three consecutive floats:

```text
[x0, y0, z0, x1, y1, z1, ...]
```

For 478 points this is 1,434 float values, or 5,736 bytes. The `Float32Array` buffer is transferred
to the page rather than copied. Connector pairs are flattened into `Uint16Array` buffers and
transferred once when the worker becomes ready. Raw webcam pixels never return from the worker.

When the page receives a landmark result, it retains that transferred raw array for Pixi rendering,
optional rest calibration, and immediate calculated-value derivation. It does not copy the array or
send it through a second worker. This avoids making the sub-millisecond arithmetic wait for two
cross-thread message hops.

## Coordinate transformation

Normalized `x` and `y` use different source dimensions. Before distance or angle calculations, the
code converts them into common image-height units:

```text
aspect = videoWidth / videoHeight
x' = x × aspect
y' = y
z' = z × aspect
```

This prevents a 640 × 480 stream from treating the same normalized horizontal and vertical delta as
the same physical image distance. Three-dimensional distances use `(x', y', z')`; gaze projections
use roll-aligned local eye axes.

The preview transformation is separate:

1. Pixi computes a contained video rectangle inside the stage.
2. Normalized landmarks are projected into that rectangle.
3. Optional mirroring changes rendered X to `1 - x`.
4. Existing triangle-mesh position buffers are updated and uploaded.
5. Pixi renders once for the result rather than running a permanent ticker.

The public horizontal gaze value follows the displayed viewer perspective, so changing the mirror
control negates that value without changing the anatomical left/right labels. Other calculated
values do not depend on preview mirroring.

## Rest-pose snapshot

The rest-pose button reads the latest complete `Float32Array` and stores only derived, scale-free
features:

- left and right eye aperture divided by vertical iris height;
- iris horizontal and vertical positions in each eye's local frame;
- the baseline upper/lower lid limits used to map vertical gaze;
- eyebrow-to-upper-lid distance divided by eye width, plus baseline iris height divided by eye
  width for calibrated output units;
- mouth width divided by face width;
- inner-lip gap divided by face width;
- mouth-corner lift divided by mouth width.

No camera image is stored. Capturing a new rest pose atomically replaces the previous feature
snapshot.

A good rest pose is forward-facing, relaxed, eyes naturally open, gaze centered, and lips together.
Calibration while smiling, blinking, looking sideways, or turning sharply intentionally shifts the
meaning of all baseline-relative values.

## Heuristics

All formulas operate over fixed landmark lists and are implemented in
`src/facemeshCalc/facemeshCalculatedValues.ts`.

### Eye opening

For the person's right eye, the three lid pairs are `(158,153)`, `(159,145)`, and `(160,144)`;
corners are `33` and `133`. For the person's left eye, the pairs are `(385,380)`, `(386,374)`, and
`(387,373)`; corners are `362` and `263`.

```text
aperture = mean(distance(each upper/lower pair))
irisHeight = distance(vertical iris ring points)
apertureRatio = aperture / irisHeight
eyeOpen = currentApertureRatio / baselineApertureRatio
```

The rest pose therefore always reports `1`: it describes how wide the eye aperture is relative to
that person's iris height. The ratio removes translation and uniform camera-distance scale. Using
multiple lid pairs reduces the effect of one noisy point.

### Gaze

Each eye creates a horizontal unit axis from its image-left corner to its image-right corner. A
perpendicular axis points toward the lower lid. Iris centers are `468` for the person's right eye
and `473` for their left eye.

Horizontal iris position is its projection from the image-left corner divided by eye width. The
baseline position becomes zero. Movement is divided by the remaining baseline distance toward the
corresponding corner, averaged across both eyes, multiplied by `2.4`, and clamped to `[-1, 1]`.

Vertical iris position is its projection from the eye center onto the local down axis, divided by
eye width. Its change from baseline is divided by the available baseline distance to the upper or
lower lid. The sign is inverted so looking down is negative. The two eyes are averaged.

This compensates for face translation, uniform scale, and in-plane roll. It does not perform
physical eyeball reconstruction or compensate perfectly for strong yaw, eyelid occlusion, glasses,
or off-axis cameras.

### Eyebrow opening

The person's right eyebrow uses points `70, 63, 105, 66, 107`; the left uses
`300, 293, 334, 296, 336`. Each side compares the eyebrow center with its upper-lid center using 3D
landmark distance:

```text
currentGapRatio = distance3D(browCenter, upperLidCenter) / currentEyeWidth3D
baselineGapRatio = baselineDistance3D / baselineEyeWidth3D
baselineIrisRatio = baselineIrisHeight3D / baselineEyeWidth3D
browOpen = ((currentGapRatio - baselineGapRatio) / baselineIrisRatio) × 1.4
```

This expresses the change in calibrated iris-height units without dividing by the current iris
height. The latter visibly foreshortens when the face pitches back and previously created false
eyebrow movement. Normalizing current brow gap by current eye width and converting through only the
rest-pose iris ratio makes the result substantially more stable under pitch. The final `1.4×`
sensitivity factor is applied before clamping.

### Mouth width and opening

Mouth corners are `61` and `291`, inner upper/lower lips are `13` and `14`, and cheek points `234`
and `454` provide the local face-width reference.

```text
normalizedWidth = distance(61, 291) / distance(234, 454)
mouth.width = currentNormalizedWidth / baselineNormalizedWidth

normalizedOpening = distance(13, 14) / distance(234, 454)
mouth.open = (currentNormalizedOpening / baselineNormalizedWidth) × 1.4
```

Consequently, an inner-lip gap as large as the person's rest-pose mouth width produces
`mouth.open = 1.4` after local face-scale normalization.

### Smile likelihood

The eye-center line supplies a roll-aligned face horizontal axis. Its perpendicular supplies face
down. Corner lift is the projection of the vector from the averaged mouth corners to the inner-lip
center onto face-down, divided by current mouth width. Higher corners produce a larger positive
value.

```text
widthSignal = clamp((mouth.width - 1) / 0.25, 0, 1)
cornerSignal = clamp((currentCornerLift - baselineCornerLift) / 0.08, 0, 1)
mouth.smiling = clamp(0.45 × widthSignal + 0.55 × cornerSignal, 0, 1)
```

This output is labeled a likelihood only for convenient control mapping. It is not a statistical
probability, emotion recognition, or a medical/behavioral assessment. A wide grimace can score
high, and a subtle closed-mouth smile can score low.

## Webcam-to-output pipeline

```text
User starts webcam
  → getUserMedia requests the selected camera and capture resolution
  → metadata reports the actual video dimensions
  → user starts motion capture
  → this page creates one inference module worker
  → worker downloads the pinned WASM runtime and landmark task
  → worker initializes VIDEO mode with numFaces = 1
  → worker transfers static connector arrays once
  → page continuously rearms capture at the selected target rate
  → createImageBitmap resizes the current video frame
  → one transferable ImageBitmap enters the worker
  → synchronous detectForVideo runs off the UI thread
  → first face becomes one transferable Float32Array
  → page releases the one-frame inference gate
  → page stores the latest landmarks for optional rest calibration
  → if calibrated, fixed-cost geometry immediately creates FacemeshCalculatedValues
  → latest typed values are retained at full inference rate
  → cached meter/output elements display the newest values at no more than 10 Hz
  → Pixi reprojects the raw data into persistent line-mesh buffers and renders once
  → the already-armed capture callback admits the next eligible video frame
```

The strict one-frame-in-flight rule bounds inference memory and latency. If inference is slower than
the selected target rate, intermediate camera frames are dropped instead of queued. The capture
callback is armed continuously, and the result handler releases its inference gate before inline
calculation. This preserves independent capture scheduling without making calculated values pay for
a second worker round trip.

## Displayed pipeline timing

The diagnostics panel displays rolling averages from the most recent one second. A complete cycle
begins when snapshot N starts and ends when snapshot N+1 starts, so it reports actual sustained
throughput rather than only the time spent inside the worker:

| Timing | Included work |
| --- | --- |
| Complete cycle | Snapshot start N through snapshot start N+1, plus the equivalent sustained FPS. |
| Webcam snapshot | `createImageBitmap()` frame acquisition and resize. |
| Face model | MediaPipe `detectForVideo()` inside the worker. |
| Landmark packing | Flattening model landmark objects into the transferable `Float32Array`. |
| Worker / transfer | Bitmap dispatch, worker scheduling outside the measured model, result transfer, and main-thread message delivery. |
| Calculations | Deriving the nine typed values from the raw landmarks. |
| Post-processing | Remaining synchronous result handling, state/diagnostic work, and Pixi mesh submission. |
| Next-frame / pacing | Time until the next eligible webcam snapshot, including target-rate pacing, fresh-video readiness, animation-frame alignment, and deferred browser rendering. |

The seven substeps partition the complete capture-to-capture cycle. Browser style/layout/paint does
not expose a synchronous completion timestamp, so its impact appears primarily in next-frame/pacing
or as GPU contention during the model step. This is why a sub-millisecond calculation can coexist
with a materially slower total cycle.

## Performance and limits

The metric function touches a fixed subset of the 478 points and performs only arithmetic,
distances, projections, clamping, and construction of one small data object. It has no loops whose
size depends on video resolution. It runs synchronously in the raw-result handler because its
sub-millisecond cost is substantially lower than copying and messaging through another worker.
The latest typed value remains full-rate, but its visual dashboard is capped at 10 Hz and uses
cached elements with change-only writes. Rolling timing text is capped at 4 Hz. The opaque sticky
header avoids the GPU compositing cost of a backdrop blur.

Automated coverage:

- benchmarks 5,000 calculations and requires the mean to remain below 2 ms;
- checks the measured live browser calculation remains below 10 ms;
- verifies exact `1.4×` mouth/eyebrow and `2.4×` horizontal-gaze sensitivity;
- verifies iris-height eye calibration and pitch-foreshortening eyebrow stability;
- verifies translation/uniform-scale invariance, mirror behavior, neutral values, expression
  response, incomplete input rejection, single-worker construction, and cleanup;
- verifies all capture-to-capture timing categories publish and diagnostic dashboard paints remain
  below the raw landmark-result rate.

The calculated-values summary continues to show arithmetic-only time. The top status badge shows
worker model-plus-packing latency. The pipeline panel provides the complete end-to-end cycle and its
substep breakdown.

These values remain heuristics. Low light, motion blur, glasses, hair, eyelid occlusion, extreme
expressions, strong head turns, partial faces, distant faces, or an unsuitable rest snapshot can
reduce stability. The page deliberately does not add temporal smoothing so callers can apply
latency appropriate to their own animation rigs.
