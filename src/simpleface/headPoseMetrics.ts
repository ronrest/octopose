import { FACE_DETECTION_FLOATS_PER_FACE } from "./faceDetectorMessages";

export interface HeadPoseSignals {
  centerX: number;
  centerY: number;
  pitchRatio: number;
  rollRadians: number;
  yawRatio: number;
}

export interface HeadCenter {
  x: number;
  y: number;
}

export interface HeadPoseMetrics {
  pitchDegrees: number;
  rollDegrees: number;
  yawDegrees: number;
}

interface FacePoint {
  x: number;
  y: number;
}

const radiansToDegrees = 180 / Math.PI;
const yawDegreesPerRatio = 190;
const pitchDegreesPerRatio = 70;
const minimumFeatureSpan = 0.0001;

/** Extracts roll and scale-independent yaw/pitch signals from the largest detected face. */
export function calculateHeadPoseSignals({
  detections,
  videoHeight,
  videoWidth,
}: {
  detections: Float32Array;
  videoHeight: number;
  videoWidth: number;
}): HeadPoseSignals | null {
  const detectionOffset = findPrimaryDetectionOffset(detections);
  if (detectionOffset === null) {
    return null;
  }

  const boxX = detections[detectionOffset] ?? 0;
  const boxY = detections[detectionOffset + 1] ?? 0;
  const boxWidth = detections[detectionOffset + 2] ?? 0;
  const boxHeight = detections[detectionOffset + 3] ?? 0;
  const aspectRatio = Math.max(videoWidth, 1) / Math.max(videoHeight, 1);
  const leftEye = readAspectCorrectedPoint(detections, detectionOffset, 0, aspectRatio);
  const rightEye = readAspectCorrectedPoint(detections, detectionOffset, 1, aspectRatio);
  const noseTip = readAspectCorrectedPoint(detections, detectionOffset, 2, aspectRatio);
  const mouth = readAspectCorrectedPoint(detections, detectionOffset, 3, aspectRatio);
  const leftTragion = readAspectCorrectedPoint(detections, detectionOffset, 4, aspectRatio);
  const rightTragion = readAspectCorrectedPoint(detections, detectionOffset, 5, aspectRatio);
  const eyeDeltaX = rightEye.x - leftEye.x;
  const eyeDeltaY = rightEye.y - leftEye.y;
  const eyeSpan = Math.hypot(eyeDeltaX, eyeDeltaY);
  if (eyeSpan < minimumFeatureSpan || boxWidth <= 0 || boxHeight <= 0) {
    return null;
  }

  const rollRadians = Math.atan2(eyeDeltaY, eyeDeltaX);
  const origin = {
    x: (leftEye.x + rightEye.x) / 2,
    y: (leftEye.y + rightEye.y) / 2,
  };
  const levelledLeftEye = removeRoll(leftEye, origin, rollRadians);
  const levelledRightEye = removeRoll(rightEye, origin, rollRadians);
  const levelledNose = removeRoll(noseTip, origin, rollRadians);
  const levelledMouth = removeRoll(mouth, origin, rollRadians);
  const levelledLeftTragion = removeRoll(leftTragion, origin, rollRadians);
  const levelledRightTragion = removeRoll(rightTragion, origin, rollRadians);
  const tragionSpan = Math.abs(levelledRightTragion.x - levelledLeftTragion.x);
  const eyeToMouthSpan = levelledMouth.y - (levelledLeftEye.y + levelledRightEye.y) / 2;
  if (tragionSpan < minimumFeatureSpan || Math.abs(eyeToMouthSpan) < minimumFeatureSpan) {
    return null;
  }

  // DESIGN CHOICE: 0012 estimate relative head pose from flat BlazeFace points.
  // (See docs/design_choices/0012_estimate_relative_head_pose.md).
  // BlazeFace supplies no 3D pose. Ratios measured after removing roll are calibrated against a
  // user-defined neutral frame so they remain useful without pretending to be absolute 3D angles.
  const tragionMidpointX = (levelledLeftTragion.x + levelledRightTragion.x) / 2;
  const eyeMidpointY = (levelledLeftEye.y + levelledRightEye.y) / 2;
  const yawRatio = (levelledNose.x - tragionMidpointX) / tragionSpan;
  const pitchRatio = (levelledNose.y - eyeMidpointY) / eyeToMouthSpan;
  const signals = {
    centerX: boxX + boxWidth / 2,
    centerY: boxY + boxHeight / 2,
    pitchRatio,
    rollRadians,
    yawRatio,
  };

  return Object.values(signals).every(Number.isFinite) ? signals : null;
}

/**
 * Maps the raw box center into viewer-facing coordinates where the frame center is zero and
 * positive X/Y point toward the displayed top-right corner.
 */
export function calculateViewerHeadCenter({
  mirrored,
  signals,
}: {
  mirrored: boolean;
  signals: HeadPoseSignals;
}): HeadCenter {
  const displayedCenterX = mirrored ? 1 - signals.centerX : signals.centerX;
  return {
    x: clamp((displayedCenterX - 0.5) * 2, -1, 1),
    y: clamp((0.5 - signals.centerY) * 2, -1, 1),
  };
}

/** Converts current signals into neutral-relative approximate angles. */
export function calculateRelativeHeadPose({
  baseline,
  current,
}: {
  baseline: HeadPoseSignals;
  current: HeadPoseSignals;
}): HeadPoseMetrics {
  return {
    rollDegrees: clamp(
      normalizeRadians(current.rollRadians - baseline.rollRadians) * radiansToDegrees,
      -90,
      90,
    ),
    yawDegrees: clamp((current.yawRatio - baseline.yawRatio) * yawDegreesPerRatio, -90, 90),
    pitchDegrees: clamp((baseline.pitchRatio - current.pitchRatio) * pitchDegreesPerRatio, -60, 60),
  };
}

/** Smooths calibrated metrics while preserving immediate neutral calibration when no prior value exists. */
export function smoothHeadPoseMetrics({
  current,
  previous,
  response = 0.28,
}: {
  current: HeadPoseMetrics;
  previous: HeadPoseMetrics | null;
  response?: number;
}): HeadPoseMetrics {
  if (!previous) {
    return current;
  }
  const amount = clamp(response, 0, 1);
  return {
    rollDegrees: interpolate(previous.rollDegrees, current.rollDegrees, amount),
    yawDegrees: interpolate(previous.yawDegrees, current.yawDegrees, amount),
    pitchDegrees: interpolate(previous.pitchDegrees, current.pitchDegrees, amount),
  };
}

/** Chooses the largest face so distant background detections do not drive the pose controls. */
function findPrimaryDetectionOffset(detections: Float32Array): number | null {
  const faceCount = Math.floor(detections.length / FACE_DETECTION_FLOATS_PER_FACE);
  let largestArea = 0;
  let selectedOffset: number | null = null;
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    const offset = faceIndex * FACE_DETECTION_FLOATS_PER_FACE;
    const width = detections[offset + 2] ?? 0;
    const height = detections[offset + 3] ?? 0;
    const area = width * height;
    if (area > largestArea) {
      largestArea = area;
      selectedOffset = offset;
    }
  }
  return selectedOffset;
}

/** Reads a keypoint in image-plane units where X and Y share the same scale. */
function readAspectCorrectedPoint(
  detections: Float32Array,
  detectionOffset: number,
  keypointIndex: number,
  aspectRatio: number,
): FacePoint {
  const keypointOffset = detectionOffset + 6 + keypointIndex * 2;
  return {
    x: (detections[keypointOffset] ?? 0) * aspectRatio,
    y: detections[keypointOffset + 1] ?? 0,
  };
}

/** Rotates a point by the inverse eye-line roll around a stable face-local origin. */
function removeRoll(point: FacePoint, origin: FacePoint, rollRadians: number): FacePoint {
  const deltaX = point.x - origin.x;
  const deltaY = point.y - origin.y;
  const cosine = Math.cos(rollRadians);
  const sine = Math.sin(rollRadians);
  return {
    x: origin.x + cosine * deltaX + sine * deltaY,
    y: origin.y - sine * deltaX + cosine * deltaY,
  };
}

/** Wraps an angle to the shortest signed rotation around the neutral orientation. */
function normalizeRadians(value: number): number {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

/** Interpolates one scalar by a bounded response amount. */
function interpolate(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Bounds one scalar to a closed interval. */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
