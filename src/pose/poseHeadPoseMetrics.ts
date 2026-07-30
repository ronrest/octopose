import type { HeadPoseSignals } from "../simpleface/headPoseMetrics";
import { POSE_LANDMARK_VALUE_COUNT } from "./poseLandmarkerMessages";

interface FacePoint {
  visibility: number;
  x: number;
  y: number;
}

const faceLandmarkIndices = Array.from({ length: 11 }, (_, index) => index);
const leftEyeIndices = [1, 2, 3];
const rightEyeIndices = [4, 5, 6];
const mouthIndices = [9, 10];
const minimumFeatureSpan = 0.0001;
const minimumLandmarkVisibility = 0.1;

/**
 * Derives scale-independent head signals from Pose Landmarker's sparse face points.
 *
 * The ratios intentionally match Simple Face's neutral-relative control mapping so both capture
 * pages expose the same coordinate and calibration contract.
 */
export function calculatePoseHeadPoseSignals({
  landmarks,
  videoHeight,
  videoWidth,
}: {
  landmarks: Float32Array;
  videoHeight: number;
  videoWidth: number;
}): HeadPoseSignals | null {
  if (landmarks.length < 11 * POSE_LANDMARK_VALUE_COUNT) {
    return null;
  }

  const aspectRatio = Math.max(videoWidth, 1) / Math.max(videoHeight, 1);
  const facePoints = faceLandmarkIndices.map((index) => readPoint(landmarks, index, 1));
  if (
    facePoints.some(
      (point) => !isFinitePoint(point) || point.visibility < minimumLandmarkVisibility,
    )
  ) {
    return null;
  }

  const leftEye = averagePoints(
    leftEyeIndices.map((index) => readPoint(landmarks, index, aspectRatio)),
  );
  const rightEye = averagePoints(
    rightEyeIndices.map((index) => readPoint(landmarks, index, aspectRatio)),
  );
  const nose = readPoint(landmarks, 0, aspectRatio);
  const leftEar = readPoint(landmarks, 7, aspectRatio);
  const rightEar = readPoint(landmarks, 8, aspectRatio);
  const mouth = averagePoints(
    mouthIndices.map((index) => readPoint(landmarks, index, aspectRatio)),
  );
  const imageLeftEye = leftEye.x <= rightEye.x ? leftEye : rightEye;
  const imageRightEye = leftEye.x <= rightEye.x ? rightEye : leftEye;
  const eyeDeltaX = imageRightEye.x - imageLeftEye.x;
  const eyeDeltaY = imageRightEye.y - imageLeftEye.y;
  if (Math.hypot(eyeDeltaX, eyeDeltaY) < minimumFeatureSpan) {
    return null;
  }

  const rollRadians = Math.atan2(eyeDeltaY, eyeDeltaX);
  const origin = averagePoints([imageLeftEye, imageRightEye]);
  const levelledLeftEye = removeRoll(imageLeftEye, origin, rollRadians);
  const levelledRightEye = removeRoll(imageRightEye, origin, rollRadians);
  const levelledNose = removeRoll(nose, origin, rollRadians);
  const levelledMouth = removeRoll(mouth, origin, rollRadians);
  const levelledLeftEar = removeRoll(leftEar, origin, rollRadians);
  const levelledRightEar = removeRoll(rightEar, origin, rollRadians);
  const earSpan = Math.abs(levelledRightEar.x - levelledLeftEar.x);
  const eyeMidpointY = (levelledLeftEye.y + levelledRightEye.y) / 2;
  const eyeToMouthSpan = levelledMouth.y - eyeMidpointY;
  if (earSpan < minimumFeatureSpan || Math.abs(eyeToMouthSpan) < minimumFeatureSpan) {
    return null;
  }

  // DESIGN CHOICE: 0014 estimate relative head pose from sparse Pose Landmarker face points.
  // (See docs/design_choices/0014_estimate_pose_head_orientation.md).
  const centerBounds = findBounds(facePoints);
  const earMidpointX = (levelledLeftEar.x + levelledRightEar.x) / 2;
  const signals = {
    centerX: (centerBounds.minimumX + centerBounds.maximumX) / 2,
    centerY: (centerBounds.minimumY + centerBounds.maximumY) / 2,
    pitchRatio: (levelledNose.y - eyeMidpointY) / eyeToMouthSpan,
    rollRadians,
    yawRatio: (levelledNose.x - earMidpointX) / earSpan,
  };

  return Object.values(signals).every(Number.isFinite) ? signals : null;
}

/** Reads one flattened landmark while correcting X only when angle geometry needs equal units. */
function readPoint(landmarks: Float32Array, landmarkIndex: number, aspectRatio: number): FacePoint {
  const offset = landmarkIndex * POSE_LANDMARK_VALUE_COUNT;
  return {
    x: (landmarks[offset] ?? Number.NaN) * aspectRatio,
    y: landmarks[offset + 1] ?? Number.NaN,
    visibility: landmarks[offset + 3] ?? Number.NaN,
  };
}

/** Produces a stable representative point for one multi-landmark facial feature. */
function averagePoints(points: FacePoint[]): FacePoint {
  const divisor = Math.max(points.length, 1);
  return {
    x: points.reduce((total, point) => total + point.x, 0) / divisor,
    y: points.reduce((total, point) => total + point.y, 0) / divisor,
    visibility: points.reduce((total, point) => total + point.visibility, 0) / divisor,
  };
}

/** Finds the normalized image bounds of Pose Landmarker's eleven facial points. */
function findBounds(points: FacePoint[]): {
  maximumX: number;
  maximumY: number;
  minimumX: number;
  minimumY: number;
} {
  return points.reduce(
    (bounds, point) => ({
      maximumX: Math.max(bounds.maximumX, point.x),
      maximumY: Math.max(bounds.maximumY, point.y),
      minimumX: Math.min(bounds.minimumX, point.x),
      minimumY: Math.min(bounds.minimumY, point.y),
    }),
    {
      maximumX: Number.NEGATIVE_INFINITY,
      maximumY: Number.NEGATIVE_INFINITY,
      minimumX: Number.POSITIVE_INFINITY,
      minimumY: Number.POSITIVE_INFINITY,
    },
  );
}

/** Rotates a point by the inverse eye-line roll around a face-local origin. */
function removeRoll(point: FacePoint, origin: FacePoint, rollRadians: number): FacePoint {
  const deltaX = point.x - origin.x;
  const deltaY = point.y - origin.y;
  const cosine = Math.cos(rollRadians);
  const sine = Math.sin(rollRadians);
  return {
    x: origin.x + cosine * deltaX + sine * deltaY,
    y: origin.y - sine * deltaX + cosine * deltaY,
    visibility: point.visibility,
  };
}

/** Rejects malformed worker data before it can become diagnostic or renderer state. */
function isFinitePoint(point: FacePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.visibility);
}
