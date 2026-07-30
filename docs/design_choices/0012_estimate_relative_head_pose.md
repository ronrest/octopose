# DESIGN CHOICE: 0012 - Estimate relative head pose from flat BlazeFace points

The Simple Face page needs head center, roll, yaw, and pitch without replacing its fast BlazeFace
short-range detector. BlazeFace returns a face box and six 2D points, not a 3D transformation or
camera calibration. Roll is directly observable from the eye line, but yaw and pitch cannot be
recovered as physically correct angles from those inputs alone.

## Attempted Approaches and Issues

### Report only roll

The BlazeFace paper explicitly describes using its keypoints to estimate roll. Restricting the page
to roll would be technically clean, but would omit the approximate yaw and pitch controls needed for
simple PNG-tuber motion.

### Treat raw pixel displacement as degrees

Raw nose displacement changes when the user moves closer to the camera, when capture resolution
changes, and when the face rolls. Mapping those pixels directly to degrees would make controls depend
on face size and mix multiple rotation axes together.

### Solve a full perspective-n-point pose

A perspective-n-point solver normally needs calibrated camera intrinsics and reliable
correspondences to a known 3D face model. This page has neither. Adding a generic model and a custom
solver would add substantial complexity while still producing device- and face-dependent absolute
angles. It would also undermine the goal of keeping Simple Face meaningfully lighter than Face Mesh.

## Choice Made

Use a user-captured neutral frame and calculate relative, scale-independent signals from the largest
detected face:

- Center maps the face-box center to `[-1, 1]` around the displayed webcam midpoint, with positive X
  pointing right and positive Y pointing up. X respects preview mirroring.
- Roll is the aspect-corrected eye-line angle.
- All keypoints are levelled by removing roll before the remaining calculations.
- Yaw is the nose's horizontal displacement from the tragion midpoint divided by tragion span.
- Pitch is the nose's vertical position between the eye midpoint and mouth.

The neutral signals are subtracted before yaw and pitch ratios are mapped to conservative,
user-friendly degree-like ranges. Values are lightly smoothed and clamped. These outputs are useful
animation controls and visual estimates, but are deliberately documented as approximations rather
than absolute physical head-pose measurements. The primary face is the largest box so a smaller
background detection is less likely to take control. Center remains camera-relative instead of being
neutral-relative so it has a stable, directly usable meaning across calibrations.
