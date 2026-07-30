# Face Mesh Motion-Capture

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


This document describes how the `/facemesh` page receives face landmarks from MediaPipe, converts
them into the data used by the PixiJS preview, and renders each result.

## Data returned by MediaPipe

The face worker configures MediaPipe's `FaceLandmarker` with:

```ts
{
  runningMode: "VIDEO",
  numFaces: 1,
  outputFaceBlendshapes: false,
  outputFacialTransformationMatrixes: false,
}
```

Consequently, the page uses only the first detected face from
`FaceLandmarkerResult.faceLandmarks`. MediaPipe structures that property as an array of faces, with
each face containing an array of `NormalizedLandmark` objects:

```ts
interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

type FaceLandmarks = NormalizedLandmark[][];
//                    └─ faces
//                       └─ landmarks belonging to each face
```

The current code reads `result.faceLandmarks[0]`. If no face is detected, that value is
`undefined`.

In other words, the two indices have different meanings:

```ts
result.faceLandmarks[faceIndex][landmarkId];
//                   │          └─ which of the 478 points on that face
//                   └─ which detected face; this application only requests face 0
```

For each landmark:

- `x` is the horizontal image coordinate normalized by the input image width. `0` is the left
  edge of the input image and `1` is the right edge.
- `y` is the vertical image coordinate normalized by the input image height. `0` is the top edge
  and `1` is the bottom edge.
- `z` is relative landmark depth. A smaller value is closer to the camera, and its magnitude uses
  approximately the same scale as `x`.
- `visibility` is part of MediaPipe's general `NormalizedLandmark` interface, but this application
  does not copy or use it.

### Landmark numbers versus flat-array indices

A **landmark number** identifies a stable vertex in MediaPipe's face topology. For example, the
connector definitions say which landmark numbers form the lips, eyes, eyebrows, irises, face oval,
and full tessellation. The app intentionally uses MediaPipe's connector definitions rather than
maintaining a separate, exhaustive anatomical name for every vertex.

A **flat-array index** identifies one scalar coordinate inside the application's
`Float32Array`. Each landmark occupies three consecutive indices:

```ts
const landmarks = new Float32Array([
  landmark0.x, // index 0: landmark 0, normalized x
  landmark0.y, // index 1: landmark 0, normalized y
  landmark0.z, // index 2: landmark 0, relative z depth
  landmark1.x, // index 3: landmark 1, normalized x
  landmark1.y, // index 4: landmark 1, normalized y
  landmark1.z, // index 5: landmark 1, relative z depth
  landmark2.x, // index 6: landmark 2, normalized x
  landmark2.y, // index 7: landmark 2, normalized y
  landmark2.z, // index 8: landmark 2, relative z depth
  // The same x/y/z pattern continues for every remaining landmark.
]);
```

For any landmark number `landmarkIndex`, its scalar indices are:

```ts
const offset = landmarkIndex * 3;
const x = landmarks[offset]; // flat index (landmarkIndex * 3) + 0
const y = landmarks[offset + 1]; // flat index (landmarkIndex * 3) + 1
const z = landmarks[offset + 2]; // flat index (landmarkIndex * 3) + 2
```

The code does not assume a fixed landmark count. It allocates `landmarkCount * 3` floats from
whatever the selected MediaPipe model returns.

### Landmark ID reference: 0–477

The current Face Landmarker model returns 478 landmarks: IDs 0–467 are the face mesh and IDs
468–477 are the ten additional iris landmarks. MediaPipe treats the 468 face points primarily as
vertices in a fixed mesh topology. It does **not** publish a unique anatomical name for every
vertex. The labels below therefore use:

- MediaPipe's published feature connector groups for lips, eyes, eyebrows, the nose, and the face
  oval.
- The small set of named reference points published with Google's TensorFlow.js face-mesh
  annotations.
- `face surface — unnamed topology vertex` when no individual semantic name is published.

“Unnamed” does not mean unused: those vertices form the triangles covering areas such as the
forehead, cheeks, temples, and the areas between named contours. It only means the API defines
their identity by vertex number and mesh connectivity instead of by an anatomical label.

The left/right names below follow MediaPipe's connector constant names. They describe the
subject's face, so they can appear reversed in an unmirrored camera image.

Sources: [MediaPipe Face Landmarker connector definitions](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/python/vision/face_landmarker.py),
[Google TensorFlow.js face-mesh annotations](https://github.com/tensorflow/tfjs-models/blob/838611c02f51159afdd77469ce67f0e26b7bbb23/face-landmarks-detection/src/mediapipe-facemesh/keypoints.ts),
and [MediaPipe's 478-landmark iris description](https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/iris.md).

```js
// SUMMARY OF WHAT EACH INDEX GETS GROUPED INTO
{
  silhouette: [
    10,  338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58,  132, 93,  234, 127, 162, 21,  54,  103, 67,  109
  ],

  lipsUpperOuter: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],
  lipsLowerOuter: [146, 91, 181, 84, 17, 314, 405, 321, 375, 291],
  lipsUpperInner: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308],
  lipsLowerInner: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],

  rightEyeUpper0: [246, 161, 160, 159, 158, 157, 173],
  rightEyeLower0: [33, 7, 163, 144, 145, 153, 154, 155, 133],
  rightEyeUpper1: [247, 30, 29, 27, 28, 56, 190],
  rightEyeLower1: [130, 25, 110, 24, 23, 22, 26, 112, 243],
  rightEyeUpper2: [113, 225, 224, 223, 222, 221, 189],
  rightEyeLower2: [226, 31, 228, 229, 230, 231, 232, 233, 244],
  rightEyeLower3: [143, 111, 117, 118, 119, 120, 121, 128, 245],

  rightEyebrowUpper: [156, 70, 63, 105, 66, 107, 55, 193],
  rightEyebrowLower: [35, 124, 46, 53, 52, 65],

  rightEyeIris: [473, 474, 475, 476, 477],

  leftEyeUpper0: [466, 388, 387, 386, 385, 384, 398],
  leftEyeLower0: [263, 249, 390, 373, 374, 380, 381, 382, 362],
  leftEyeUpper1: [467, 260, 259, 257, 258, 286, 414],
  leftEyeLower1: [359, 255, 339, 254, 253, 252, 256, 341, 463],
  leftEyeUpper2: [342, 445, 444, 443, 442, 441, 413],
  leftEyeLower2: [446, 261, 448, 449, 450, 451, 452, 453, 464],
  leftEyeLower3: [372, 340, 346, 347, 348, 349, 350, 357, 465],

  leftEyebrowUpper: [383, 300, 293, 334, 296, 336, 285, 417],
  leftEyebrowLower: [265, 353, 276, 283, 282, 295],

  leftEyeIris: [468, 469, 470, 471, 472],

  midwayBetweenEyes: [168],

  noseTip: [1],
  noseBottom: [2],
  noseRightCorner: [98],
  noseLeftCorner: [327],

  rightCheek: [205],
  leftCheek: [425]
};

```


```text
  0  lips contour
  1  nose tip
  2  bottom of nose
  3  face surface — unnamed topology vertex
  4  nose contour / bridge
  5  nose contour / bridge
  6  nose contour / bridge
  7  right eye contour
  8  face surface — unnamed topology vertex
  9  face surface — unnamed topology vertex
 10  face oval / silhouette
 11  face surface — unnamed topology vertex
 12  face surface — unnamed topology vertex
 13  lips contour
 14  lips contour
 15  face surface — unnamed topology vertex
 16  face surface — unnamed topology vertex
 17  lips contour
 18  face surface — unnamed topology vertex
 19  nose contour / bridge
 20  face surface — unnamed topology vertex
 21  face oval / silhouette
 22  face surface — unnamed topology vertex
 23  face surface — unnamed topology vertex
 24  face surface — unnamed topology vertex
 25  face surface — unnamed topology vertex
 26  face surface — unnamed topology vertex
 27  face surface — unnamed topology vertex
 28  face surface — unnamed topology vertex
 29  face surface — unnamed topology vertex
 30  face surface — unnamed topology vertex
 31  face surface — unnamed topology vertex
 32  face surface — unnamed topology vertex
 33  right eye contour
 34  face surface — unnamed topology vertex
 35  face surface — unnamed topology vertex
 36  face surface — unnamed topology vertex
 37  lips contour
 38  face surface — unnamed topology vertex
 39  lips contour
 40  lips contour
 41  face surface — unnamed topology vertex
 42  face surface — unnamed topology vertex
 43  face surface — unnamed topology vertex
 44  face surface — unnamed topology vertex
 45  nose contour / bridge
 46  right eyebrow contour
 47  face surface — unnamed topology vertex
 48  nose contour / bridge
 49  face surface — unnamed topology vertex
 50  face surface — unnamed topology vertex
 51  face surface — unnamed topology vertex
 52  right eyebrow contour
 53  right eyebrow contour
 54  face oval / silhouette
 55  right eyebrow contour
 56  face surface — unnamed topology vertex
 57  face surface — unnamed topology vertex
 58  face oval / silhouette
 59  face surface — unnamed topology vertex
 60  face surface — unnamed topology vertex
 61  lips contour
 62  face surface — unnamed topology vertex
 63  right eyebrow contour
 64  nose contour / bridge
 65  right eyebrow contour
 66  right eyebrow contour
 67  face oval / silhouette
 68  face surface — unnamed topology vertex
 69  face surface — unnamed topology vertex
 70  right eyebrow contour
 71  face surface — unnamed topology vertex
 72  face surface — unnamed topology vertex
 73  face surface — unnamed topology vertex
 74  face surface — unnamed topology vertex
 75  face surface — unnamed topology vertex
 76  face surface — unnamed topology vertex
 77  face surface — unnamed topology vertex
 78  lips contour
 79  face surface — unnamed topology vertex
 80  lips contour
 81  lips contour
 82  lips contour
 83  face surface — unnamed topology vertex
 84  lips contour
 85  face surface — unnamed topology vertex
 86  face surface — unnamed topology vertex
 87  lips contour
 88  lips contour
 89  face surface — unnamed topology vertex
 90  face surface — unnamed topology vertex
 91  lips contour
 92  face surface — unnamed topology vertex
 93  face oval / silhouette
 94  nose contour / bridge
 95  lips contour
 96  face surface — unnamed topology vertex
 97  nose contour / bridge
 98  right corner of nose
 99  face surface — unnamed topology vertex
100  face surface — unnamed topology vertex
101  face surface — unnamed topology vertex
102  face surface — unnamed topology vertex
103  face oval / silhouette
104  face surface — unnamed topology vertex
105  right eyebrow contour
106  face surface — unnamed topology vertex
107  right eyebrow contour
108  face surface — unnamed topology vertex
109  face oval / silhouette
110  face surface — unnamed topology vertex
111  face surface — unnamed topology vertex
112  face surface — unnamed topology vertex
113  face surface — unnamed topology vertex
114  face surface — unnamed topology vertex
115  nose contour / bridge
116  face surface — unnamed topology vertex
117  face surface — unnamed topology vertex
118  face surface — unnamed topology vertex
119  face surface — unnamed topology vertex
120  face surface — unnamed topology vertex
121  face surface — unnamed topology vertex
122  face surface — unnamed topology vertex
123  face surface — unnamed topology vertex
124  face surface — unnamed topology vertex
125  face surface — unnamed topology vertex
126  face surface — unnamed topology vertex
127  face oval / silhouette
128  face surface — unnamed topology vertex
129  face surface — unnamed topology vertex
130  face surface — unnamed topology vertex
131  face surface — unnamed topology vertex
132  face oval / silhouette
133  right eye contour
134  face surface — unnamed topology vertex
135  face surface — unnamed topology vertex
136  face oval / silhouette
137  face surface — unnamed topology vertex
138  face surface — unnamed topology vertex
139  face surface — unnamed topology vertex
140  face surface — unnamed topology vertex
141  face surface — unnamed topology vertex
142  face surface — unnamed topology vertex
143  face surface — unnamed topology vertex
144  right eye contour
145  right eye contour
146  lips contour
147  face surface — unnamed topology vertex
148  face oval / silhouette
149  face oval / silhouette
150  face oval / silhouette
151  face surface — unnamed topology vertex
152  face oval / silhouette
153  right eye contour
154  right eye contour
155  right eye contour
156  face surface — unnamed topology vertex
157  right eye contour
158  right eye contour
159  right eye contour
160  right eye contour
161  right eye contour
162  face oval / silhouette
163  right eye contour
164  face surface — unnamed topology vertex
165  face surface — unnamed topology vertex
166  face surface — unnamed topology vertex
167  face surface — unnamed topology vertex
168  midpoint between the eyes; nose contour / bridge
169  face surface — unnamed topology vertex
170  face surface — unnamed topology vertex
171  face surface — unnamed topology vertex
172  face oval / silhouette
173  right eye contour
174  face surface — unnamed topology vertex
175  face surface — unnamed topology vertex
176  face oval / silhouette
177  face surface — unnamed topology vertex
178  lips contour
179  face surface — unnamed topology vertex
180  face surface — unnamed topology vertex
181  lips contour
182  face surface — unnamed topology vertex
183  face surface — unnamed topology vertex
184  face surface — unnamed topology vertex
185  lips contour
186  face surface — unnamed topology vertex
187  face surface — unnamed topology vertex
188  face surface — unnamed topology vertex
189  face surface — unnamed topology vertex
190  face surface — unnamed topology vertex
191  lips contour
192  face surface — unnamed topology vertex
193  face surface — unnamed topology vertex
194  face surface — unnamed topology vertex
195  nose contour / bridge
196  face surface — unnamed topology vertex
197  nose contour / bridge
198  face surface — unnamed topology vertex
199  face surface — unnamed topology vertex
200  face surface — unnamed topology vertex
201  face surface — unnamed topology vertex
202  face surface — unnamed topology vertex
203  face surface — unnamed topology vertex
204  face surface — unnamed topology vertex
205  right cheek reference point
206  face surface — unnamed topology vertex
207  face surface — unnamed topology vertex
208  face surface — unnamed topology vertex
209  face surface — unnamed topology vertex
210  face surface — unnamed topology vertex
211  face surface — unnamed topology vertex
212  face surface — unnamed topology vertex
213  face surface — unnamed topology vertex
214  face surface — unnamed topology vertex
215  face surface — unnamed topology vertex
216  face surface — unnamed topology vertex
217  face surface — unnamed topology vertex
218  face surface — unnamed topology vertex
219  face surface — unnamed topology vertex
220  nose contour / bridge
221  face surface — unnamed topology vertex
222  face surface — unnamed topology vertex
223  face surface — unnamed topology vertex
224  face surface — unnamed topology vertex
225  face surface — unnamed topology vertex
226  face surface — unnamed topology vertex
227  face surface — unnamed topology vertex
228  face surface — unnamed topology vertex
229  face surface — unnamed topology vertex
230  face surface — unnamed topology vertex
231  face surface — unnamed topology vertex
232  face surface — unnamed topology vertex
233  face surface — unnamed topology vertex
234  face oval / silhouette
235  face surface — unnamed topology vertex
236  face surface — unnamed topology vertex
237  face surface — unnamed topology vertex
238  face surface — unnamed topology vertex
239  face surface — unnamed topology vertex
240  face surface — unnamed topology vertex
241  face surface — unnamed topology vertex
242  face surface — unnamed topology vertex
243  face surface — unnamed topology vertex
244  face surface — unnamed topology vertex
245  face surface — unnamed topology vertex
246  right eye contour
247  face surface — unnamed topology vertex
248  face surface — unnamed topology vertex
249  left eye contour
250  face surface — unnamed topology vertex
251  face oval / silhouette
252  face surface — unnamed topology vertex
253  face surface — unnamed topology vertex
254  face surface — unnamed topology vertex
255  face surface — unnamed topology vertex
256  face surface — unnamed topology vertex
257  face surface — unnamed topology vertex
258  face surface — unnamed topology vertex
259  face surface — unnamed topology vertex
260  face surface — unnamed topology vertex
261  face surface — unnamed topology vertex
262  face surface — unnamed topology vertex
263  left eye contour
264  face surface — unnamed topology vertex
265  face surface — unnamed topology vertex
266  face surface — unnamed topology vertex
267  lips contour
268  face surface — unnamed topology vertex
269  lips contour
270  lips contour
271  face surface — unnamed topology vertex
272  face surface — unnamed topology vertex
273  face surface — unnamed topology vertex
274  face surface — unnamed topology vertex
275  nose contour / bridge
276  left eyebrow contour
277  face surface — unnamed topology vertex
278  nose contour / bridge
279  face surface — unnamed topology vertex
280  face surface — unnamed topology vertex
281  face surface — unnamed topology vertex
282  left eyebrow contour
283  left eyebrow contour
284  face oval / silhouette
285  left eyebrow contour
286  face surface — unnamed topology vertex
287  face surface — unnamed topology vertex
288  face oval / silhouette
289  face surface — unnamed topology vertex
290  face surface — unnamed topology vertex
291  lips contour
292  face surface — unnamed topology vertex
293  left eyebrow contour
294  nose contour / bridge
295  left eyebrow contour
296  left eyebrow contour
297  face oval / silhouette
298  face surface — unnamed topology vertex
299  face surface — unnamed topology vertex
300  left eyebrow contour
301  face surface — unnamed topology vertex
302  face surface — unnamed topology vertex
303  face surface — unnamed topology vertex
304  face surface — unnamed topology vertex
305  face surface — unnamed topology vertex
306  face surface — unnamed topology vertex
307  face surface — unnamed topology vertex
308  lips contour
309  face surface — unnamed topology vertex
310  lips contour
311  lips contour
312  lips contour
313  face surface — unnamed topology vertex
314  lips contour
315  face surface — unnamed topology vertex
316  face surface — unnamed topology vertex
317  lips contour
318  lips contour
319  face surface — unnamed topology vertex
320  face surface — unnamed topology vertex
321  lips contour
322  face surface — unnamed topology vertex
323  face oval / silhouette
324  lips contour
325  face surface — unnamed topology vertex
326  nose contour / bridge
327  left corner of nose
328  face surface — unnamed topology vertex
329  face surface — unnamed topology vertex
330  face surface — unnamed topology vertex
331  face surface — unnamed topology vertex
332  face oval / silhouette
333  face surface — unnamed topology vertex
334  left eyebrow contour
335  face surface — unnamed topology vertex
336  left eyebrow contour
337  face surface — unnamed topology vertex
338  face oval / silhouette
339  face surface — unnamed topology vertex
340  face surface — unnamed topology vertex
341  face surface — unnamed topology vertex
342  face surface — unnamed topology vertex
343  face surface — unnamed topology vertex
344  nose contour / bridge
345  face surface — unnamed topology vertex
346  face surface — unnamed topology vertex
347  face surface — unnamed topology vertex
348  face surface — unnamed topology vertex
349  face surface — unnamed topology vertex
350  face surface — unnamed topology vertex
351  face surface — unnamed topology vertex
352  face surface — unnamed topology vertex
353  face surface — unnamed topology vertex
354  face surface — unnamed topology vertex
355  face surface — unnamed topology vertex
356  face oval / silhouette
357  face surface — unnamed topology vertex
358  face surface — unnamed topology vertex
359  face surface — unnamed topology vertex
360  face surface — unnamed topology vertex
361  face oval / silhouette
362  left eye contour
363  face surface — unnamed topology vertex
364  face surface — unnamed topology vertex
365  face oval / silhouette
366  face surface — unnamed topology vertex
367  face surface — unnamed topology vertex
368  face surface — unnamed topology vertex
369  face surface — unnamed topology vertex
370  face surface — unnamed topology vertex
371  face surface — unnamed topology vertex
372  face surface — unnamed topology vertex
373  left eye contour
374  left eye contour
375  lips contour
376  face surface — unnamed topology vertex
377  face oval / silhouette
378  face oval / silhouette
379  face oval / silhouette
380  left eye contour
381  left eye contour
382  left eye contour
383  face surface — unnamed topology vertex
384  left eye contour
385  left eye contour
386  left eye contour
387  left eye contour
388  left eye contour
389  face oval / silhouette
390  left eye contour
391  face surface — unnamed topology vertex
392  face surface — unnamed topology vertex
393  face surface — unnamed topology vertex
394  face surface — unnamed topology vertex
395  face surface — unnamed topology vertex
396  face surface — unnamed topology vertex
397  face oval / silhouette
398  left eye contour
399  face surface — unnamed topology vertex
400  face oval / silhouette
401  face surface — unnamed topology vertex
402  lips contour
403  face surface — unnamed topology vertex
404  face surface — unnamed topology vertex
405  lips contour
406  face surface — unnamed topology vertex
407  face surface — unnamed topology vertex
408  face surface — unnamed topology vertex
409  lips contour
410  face surface — unnamed topology vertex
411  face surface — unnamed topology vertex
412  face surface — unnamed topology vertex
413  face surface — unnamed topology vertex
414  face surface — unnamed topology vertex
415  lips contour
416  face surface — unnamed topology vertex
417  face surface — unnamed topology vertex
418  face surface — unnamed topology vertex
419  face surface — unnamed topology vertex
420  face surface — unnamed topology vertex
421  face surface — unnamed topology vertex
422  face surface — unnamed topology vertex
423  face surface — unnamed topology vertex
424  face surface — unnamed topology vertex
425  left cheek reference point
426  face surface — unnamed topology vertex
427  face surface — unnamed topology vertex
428  face surface — unnamed topology vertex
429  face surface — unnamed topology vertex
430  face surface — unnamed topology vertex
431  face surface — unnamed topology vertex
432  face surface — unnamed topology vertex
433  face surface — unnamed topology vertex
434  face surface — unnamed topology vertex
435  face surface — unnamed topology vertex
436  face surface — unnamed topology vertex
437  face surface — unnamed topology vertex
438  face surface — unnamed topology vertex
439  face surface — unnamed topology vertex
440  nose contour / bridge
441  face surface — unnamed topology vertex
442  face surface — unnamed topology vertex
443  face surface — unnamed topology vertex
444  face surface — unnamed topology vertex
445  face surface — unnamed topology vertex
446  face surface — unnamed topology vertex
447  face surface — unnamed topology vertex
448  face surface — unnamed topology vertex
449  face surface — unnamed topology vertex
450  face surface — unnamed topology vertex
451  face surface — unnamed topology vertex
452  face surface — unnamed topology vertex
453  face surface — unnamed topology vertex
454  face oval / silhouette
455  face surface — unnamed topology vertex
456  face surface — unnamed topology vertex
457  face surface — unnamed topology vertex
458  face surface — unnamed topology vertex
459  face surface — unnamed topology vertex
460  face surface — unnamed topology vertex
461  face surface — unnamed topology vertex
462  face surface — unnamed topology vertex
463  face surface — unnamed topology vertex
464  face surface — unnamed topology vertex
465  face surface — unnamed topology vertex
466  left eye contour
467  face surface — unnamed topology vertex
468  right iris centre
469  right iris contour
470  right iris contour
471  right iris contour
472  right iris contour
473  left iris centre
474  left iris contour
475  left iris contour
476  left iris contour
477  left iris contour
```

### Connector data: which dots should be joined?

The landmark array is only a list of dots. It tells the application where point `0`, point `1`,
point `2`, and so on are located, but it does not say which dots form a lip, eye, or triangle.

Connector data is MediaPipe's separate set of **join instructions**. Each instruction contains two
landmark IDs and means “draw a line from the first point to the second point.”

For example, part of the lips connector data is conceptually:

```text
61 → 146   Draw a line from landmark 61 to landmark 146.
146 → 91   Continue from landmark 146 to landmark 91.
91 → 181   Continue from landmark 91 to landmark 181.
```

Following all the lip pairs draws the lip outlines. Following all the eye pairs draws the eyelids.
Following all the face-oval pairs draws the silhouette. The tessellation set contains the edges of
the small triangles covering the face surface.

The same landmark can appear in several pairs and sets. That does not create another copy of the
point; it simply means several lines meet at that point.

The application groups these instructions by the feature they draw:

```ts
interface FaceConnectorSet {
  kind:
    | "tessellation"
    | "faceOval"
    | "lips"
    | "leftEye"
    | "leftEyebrow"
    | "leftIris"
    | "rightEye"
    | "rightEyebrow"
    | "rightIris";
  pairs: Uint16Array;
}
```

Within each group, `pairs` is a flat list of landmark IDs. Every two entries are one join
instruction:

```ts
const pairs = new Uint16Array([
  61, // index 0: line 0 starts at landmark 61
  146, // index 1: line 0 ends at landmark 146
  146, // index 2: line 1 starts at landmark 146
  91, // index 3: line 1 ends at landmark 91
]);
```

The connector IDs never change while tracking. Only the coordinates stored at those IDs move. For
that reason:

1. The worker sends the connector sets once, when MediaPipe finishes initializing.
2. Pixi creates reusable line geometry for those connections.
3. Each inference result supplies new coordinates for the same landmark IDs.
4. Pixi looks up both endpoints of every pair and moves the existing line vertices.

In short, landmarks are the moving dots; connectors are the permanent instructions describing
which dots Pixi should join.

## Converting a MediaPipe result into `FaceMeshFrame`

The worker's `flattenLandmarks()` function converts MediaPipe's landmark objects into one
`Float32Array`:

```ts
const flattened = new Float32Array(landmarks.length * 3);

for (let landmarkIndex = 0; landmarkIndex < landmarks.length; landmarkIndex += 1) {
  const landmark = landmarks[landmarkIndex];
  const offset = landmarkIndex * 3;

  flattened[offset] = landmark.x;
  flattened[offset + 1] = landmark.y;
  flattened[offset + 2] = landmark.z;
}
```

The worker wraps that array in a result message:

```ts
{
  type: "result",
  landmarks: Float32Array | null,
  latencyMilliseconds: number,
  sequence: number,
}
```

`landmarks` is `null` if MediaPipe did not detect a face. The array's underlying `ArrayBuffer` is
transferred to the main thread rather than cloned:

```ts
workerScope.postMessage(message, landmarks ? [landmarks.buffer] : []);
```

After transfer, the worker no longer owns that buffer. The main-thread worker-message handler
combines the received coordinates with the current preview information:

```ts
interface FaceMeshFrame {
  landmarks: Float32Array;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
}

renderer.update({
  landmarks: response.landmarks,
  mirrored: settings.mirrored,
  videoWidth: video.videoWidth,
  videoHeight: video.videoHeight,
});
```

`FaceMeshFrame` is therefore not another copy or transformation of the landmark values. It is a
small wrapper around the transferred array plus the information needed to project normalized
coordinates into the preview.

The latest frame is cached directly by `PixiFaceMeshRenderer`. Landmark frames are not stored in
React state, and old frames are not retained as a history.

## Webcam-to-Pixi pipeline


```
requestAnimationFrame capture loop
        ↓
Create resized ImageBitmap from webcam
        ↓
Send bitmap to MediaPipe worker
        ↓
MediaPipe returns landmarks
        ↓
Flatten landmarks into Float32Array
        ↓
Transfer array buffer back to main thread
        ↓
renderer.update(frame)
        ↓
Rewrite Pixi position buffers
        ↓
Render once
```


1. The user starts the webcam. The browser places the selected `MediaStream` into the page's
   `<video>` element.
2. The user starts motion capture. The page creates a module worker and asks it to initialize
   MediaPipe in `VIDEO` mode.
3. Once initialized, the worker returns the static connector sets. The Pixi renderer creates
   reusable mesh geometry and GPU buffers for those connectors.
4. The page starts a `requestAnimationFrame` capture loop. This is a webcam-capture scheduler, not
   the Pixi render loop.
5. The capture loop checks the configured inference frame rate, whether the video has a new frame,
   and whether another frame is already being processed.
6. When eligible, `createImageBitmap()` crops and resizes the current video frame to the configured
   inference resolution.
7. The `ImageBitmap` is transferred to the worker. At most one frame can be in flight, which
   prevents stale frames from accumulating in a queue.
8. The worker calls MediaPipe's synchronous `detectForVideo()` away from the browser's main thread.
9. The worker selects the first face, flattens its landmarks, and transfers the resulting
   `Float32Array` to the main thread.
10. If no face was found, the main thread calls `renderer.clear()`. Otherwise, it constructs a
    `FaceMeshFrame` and calls `renderer.update(frame)`.
11. Pixi projects normalized landmark `x` and `y` coordinates into the contained video viewport.
    Mirroring is applied to `x` during this projection. The current preview does not use `z` when
    drawing its two-dimensional lines.
12. For every connector pair, Pixi calculates a thin four-vertex quad. Those quads give the lines
    their configured thickness.
13. The renderer writes the new positions into existing typed arrays, marks the Pixi position
    buffers as updated, and renders the stage once.

## What triggers a PixiJS render?

The Pixi application is initialized with `autoStart: false`. Its ticker does not continuously
render at the display refresh rate. The preview is **demand-rendered** by explicit
`application.render()` calls.

The main render trigger is a completed MediaPipe worker result:

```ts
public update(frame: FaceMeshFrame): void {
  this.latestFrame = frame;
  this.renderLatestFrame();
}
```

`renderLatestFrame()` then performs the buffer upload and render:

```ts
writeFaceMeshLinePositions({
  landmarks: frame.landmarks,
  projection,
  target: runtime.geometry.positions,
  topology: runtime.topology,
});

runtime.geometry.getAttribute("aPosition").buffer.update();
runtime.mesh.visible = true;
application.render();
```

Other events also explicitly render:

- Worker initialization supplies connector sets, causing geometry creation and an initial render.
- The preview host changes size, causing a `ResizeObserver` callback to resize the renderer,
  reproject the cached frame, and render.
- The mirror setting changes, causing the cached frame to be reprojected and rendered.
- Face tracking loses a face or motion capture stops, causing the meshes to be hidden and the
  cleared stage to be rendered.
- Initial Pixi mounting renders the empty transparent stage once.

React state is used for low-frequency UI information such as camera status, tracking status,
errors, and whether a face is present. It does not trigger the per-result mesh update.

## Why use one flat `Float32Array`?

Yes, flattening is more efficient for this pipeline than using an array of three-element arrays
such as `number[][]`.

A flat `Float32Array` provides:

- **Contiguous numeric memory.** Every coordinate occupies exactly four bytes with no nested-array
  objects, references, or per-array bookkeeping.
- **Cheap worker transfer.** Its `ArrayBuffer` can be transferred between threads without cloning
  every coordinate. Ordinary nested JavaScript arrays must be structured-cloned.
- **Fewer allocations and less garbage collection.** A nested representation would allocate one
  inner array for every landmark on every inference result.
- **Predictable indexing.** `landmarkIndex * 3` finds a point immediately, and the loop is friendly
  to CPU caches.
- **A closer match to graphics APIs.** Pixi and WebGL geometry attributes ultimately use flat typed
  buffers, so a typed coordinate array avoids an unnecessary intermediate representation.

An array of arrays can be more readable when inspecting or manually editing a few points:

```ts
const points = [
  [x0, y0, z0],
  [x1, y1, z1],
];
```

That readability is useful for low-volume application data, but this page replaces all landmark
coordinates many times per second and transfers them across a worker boundary. The flat typed
array is a better fit for that hot path. The main trade-off is that callers must use the
`landmarkIndex * 3` convention rather than receiving a self-contained point object.

## Relevant source files

- [src/workers/faceLandmarker.worker.ts](src/workers/faceLandmarker.worker.ts): MediaPipe initialization, inference, flattening, and
  worker transfers.
- [src/facemesh/faceLandmarkerMessages.ts](src/facemesh/faceLandmarkerMessages.ts): worker message and connector types.
- [src/components/facemesh/useFacemeshSession.ts](src/components/facemesh/useFacemeshSession.ts): webcam capture scheduling and worker-result
  handling.
- [src/rendering/PixiFaceMeshRenderer.ts](src/rendering/PixiFaceMeshRenderer.ts): latest-frame cache, persistent Pixi geometry, and
  demand rendering.
- [src/rendering/faceMeshGeometry.ts](src/rendering/faceMeshGeometry.ts): normalized-coordinate projection and connector-quad
  position generation.
- [docs/design_choices/0011_run_face_landmarks_in_worker.md](docs/design_choices/0011_run_face_landmarks_in_worker.md): rationale for the worker,
  back-pressure, refs, and demand-rendered Pixi design.
