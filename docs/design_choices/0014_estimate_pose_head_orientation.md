# DESIGN CHOICE: 0014 - Estimate Pose head orientation from sparse face landmarks

The Pose page needs the same head-center and head-orientation controls as Simple Face while keeping
one Pose Landmarker inference pipeline. Pose Landmarker returns only eleven coarse facial points as
part of its 33-point body model. It does not return a facial transformation matrix, camera
intrinsics, or the dense geometry available from Face Landmarker.

## Attempted Approaches and Issues

### Treat the world landmarks as an absolute head coordinate system

Pose world landmarks are body-relative 3D estimates, but the face subset is sparse and does not
define a stable orthogonal head basis. Ears are frequently occluded during yaw, while the nose,
eyes, and mouth do not provide a rigid anatomical model. Reporting Euler angles from that basis
would imply physical accuracy the Lite model does not provide.

### Add a second Face Landmarker inference pass

A dense face model could provide a transformation matrix, but it would add another model download,
worker workload, and synchronization path. That conflicts with the Pose page's performance-focused
single-model design.

### Report raw image-space displacements

Pixel displacement changes with capture resolution, aspect ratio, distance from the camera, and
head roll. It would make the same movement produce different controls between sessions.

## Choice Made

Reuse the Simple Face calibration contract with Pose Landmarker's normalized landmarks 0 through
10:

- Head center is the midpoint of the normalized bounds around the eleven facial landmarks. It maps
  to viewer-facing `[-1, 1]` coordinates, where the displayed webcam center is `(0, 0)` and the
  top-right corner is `(1, 1)`.
- The three points for each eye are averaged. The eye line is ordered from image-left to
  image-right, aspect-corrected, and used for roll.
- Eyes, ears, nose, and the averaged mouth corners are levelled by removing eye-line roll.
- Yaw is the levelled nose's horizontal offset from the ear midpoint divided by ear span.
- Pitch is the levelled nose's vertical position between the eye midpoint and mouth.
- A user-captured neutral frame is subtracted before the ratios are mapped to the same conservative
  degree-like ranges and smoothing used on Simple Face.

The position remains camera-relative rather than neutral-relative. The orientation values are
useful animation controls and visual estimates, not absolute physical Euler angles. If any of the
eleven facial points is malformed or below `0.1` visibility, the current head signal is withheld
while the body skeleton can continue rendering.

The Pixi overlay keeps one persistent head widget in the lower-left corner. It changes only
transforms, guide sizes, and visibility on each result, preserving the page's demand-rendered,
allocation-stable scene.
