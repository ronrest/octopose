export interface FacemeshCalculatedValues {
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
    open: number;
    smiling: number;
    width: number;
  };
}

interface Point {
  x: number;
  y: number;
  z: number;
}

interface EyeFeatures {
  apertureToIrisHeightRatio: number;
  browGapToEyeWidthRatio: number;
  gazeBottom: number;
  gazeHorizontal: number;
  gazeTop: number;
  gazeVertical: number;
  irisHeightToEyeWidthRatio: number;
}

interface FaceFeatures {
  eyes: {
    left: EyeFeatures;
    right: EyeFeatures;
  };
  mouthCornerLiftRatio: number;
  mouthOpenRatio: number;
  mouthWidthRatio: number;
}

export interface FacemeshRestBaseline {
  features: FaceFeatures;
}

interface EyeDefinition {
  brow: readonly number[];
  cornerImageLeft: number;
  cornerImageRight: number;
  irisCenter: number;
  irisRing: readonly number[];
  lowerLid: readonly number[];
  opennessPairs: ReadonlyArray<readonly [number, number]>;
  upperLid: readonly number[];
}

const landmarkValueCount = 3;
const minimumRequiredLandmarks = 478;
const minimumFeatureSpan = 0.000_001;
const horizontalGazeSensitivity = 2.4;
const eyebrowOpenSensitivity = 1.4;
const mouthOpenSensitivity = 1.4;

// MediaPipe's left/right names are anatomical: the person's left eye appears on image right.
const eyeDefinitions: Record<"left" | "right", EyeDefinition> = {
  left: {
    brow: [300, 293, 334, 296, 336],
    cornerImageLeft: 362,
    cornerImageRight: 263,
    irisCenter: 473,
    irisRing: [474, 475, 476, 477],
    lowerLid: [380, 374, 373],
    opennessPairs: [
      [385, 380],
      [386, 374],
      [387, 373],
    ],
    upperLid: [385, 386, 387],
  },
  right: {
    brow: [70, 63, 105, 66, 107],
    cornerImageLeft: 33,
    cornerImageRight: 133,
    irisCenter: 468,
    irisRing: [469, 470, 471, 472],
    lowerLid: [153, 145, 144],
    opennessPairs: [
      [158, 153],
      [159, 145],
      [160, 144],
    ],
    upperLid: [158, 159, 160],
  },
};

/**
 * Captures the scale-free facial feature ratios used as the person's neutral reference.
 *
 * A null result means the landmark packet is incomplete or contains degenerate geometry.
 */
export function createFacemeshRestBaseline({
  landmarks,
  videoHeight,
  videoWidth,
}: {
  landmarks: Float32Array;
  videoHeight: number;
  videoWidth: number;
}): FacemeshRestBaseline | null {
  const features = extractFaceFeatures({ landmarks, videoHeight, videoWidth });
  return features ? { features } : null;
}

/**
 * Derives lightweight, baseline-relative eye, eyebrow, gaze, and mouth values.
 *
 * Every operation is fixed-cost vector arithmetic over a small landmark subset. The function does
 * not allocate or run an additional model, and its outputs remain independent of face translation
 * and uniform scale.
 */
export function calculateFacemeshValues({
  baseline,
  landmarks,
  mirrored,
  videoHeight,
  videoWidth,
}: {
  baseline: FacemeshRestBaseline;
  landmarks: Float32Array;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
}): FacemeshCalculatedValues | null {
  const current = extractFaceFeatures({ landmarks, videoHeight, videoWidth });
  if (!current) {
    return null;
  }

  const leftGaze = calculateEyeGaze(current.eyes.left, baseline.features.eyes.left);
  const rightGaze = calculateEyeGaze(current.eyes.right, baseline.features.eyes.right);
  const rawHorizontalGaze = clamp(
    ((leftGaze.horizontal + rightGaze.horizontal) / 2) * horizontalGazeSensitivity,
    -1,
    1,
  );
  const verticalGaze = clamp((leftGaze.vertical + rightGaze.vertical) / 2, -1, 1);
  const mouthWidth = safeRatio(current.mouthWidthRatio, baseline.features.mouthWidthRatio);
  const cornerLiftChange = current.mouthCornerLiftRatio - baseline.features.mouthCornerLiftRatio;
  const widthSmileSignal = clamp((mouthWidth - 1) / 0.25, 0, 1);
  const cornerSmileSignal = clamp(cornerLiftChange / 0.08, 0, 1);
  const leftEyebrowOpen = calculateEyebrowOpen(current.eyes.left, baseline.features.eyes.left);
  const rightEyebrowOpen = calculateEyebrowOpen(current.eyes.right, baseline.features.eyes.right);

  return {
    eyes: {
      open: {
        left: clamp(
          safeRatio(
            current.eyes.left.apertureToIrisHeightRatio,
            baseline.features.eyes.left.apertureToIrisHeightRatio,
          ),
          0,
          3,
        ),
        right: clamp(
          safeRatio(
            current.eyes.right.apertureToIrisHeightRatio,
            baseline.features.eyes.right.apertureToIrisHeightRatio,
          ),
          0,
          3,
        ),
      },
      gaze: {
        horizontal: mirrored ? -rawHorizontalGaze : rawHorizontalGaze,
        vertical: verticalGaze,
      },
    },
    eyebrows: {
      open: {
        left: clamp(leftEyebrowOpen * eyebrowOpenSensitivity, -3, 6),
        right: clamp(rightEyebrowOpen * eyebrowOpenSensitivity, -3, 6),
      },
    },
    mouth: {
      width: clamp(mouthWidth, 0, 3),
      open: clamp(
        safeRatio(current.mouthOpenRatio, baseline.features.mouthWidthRatio) * mouthOpenSensitivity,
        0,
        3,
      ),
      // This is an explainable geometric likelihood, not a trained probability or diagnosis.
      smiling: clamp(widthSmileSignal * 0.45 + cornerSmileSignal * 0.55, 0, 1),
    },
  };
}

/** Extracts all neutral-independent ratios in one pass over the selected landmarks. */
function extractFaceFeatures({
  landmarks,
  videoHeight,
  videoWidth,
}: {
  landmarks: Float32Array;
  videoHeight: number;
  videoWidth: number;
}): FaceFeatures | null {
  if (landmarks.length < minimumRequiredLandmarks * landmarkValueCount) {
    return null;
  }

  const aspectRatio = Math.max(videoWidth, 1) / Math.max(videoHeight, 1);
  const read = (index: number): Point => readPoint(landmarks, index, aspectRatio);
  const leftEye = extractEyeFeatures(eyeDefinitions.left, read);
  const rightEye = extractEyeFeatures(eyeDefinitions.right, read);
  const faceWidth = distance(read(234), read(454));
  const mouthWidth = distance(read(61), read(291));
  const mouthOpen = distance(read(13), read(14));
  const imageLeftEye = averagePoints([
    read(eyeDefinitions.right.cornerImageLeft),
    read(eyeDefinitions.right.cornerImageRight),
  ]);
  const imageRightEye = averagePoints([
    read(eyeDefinitions.left.cornerImageLeft),
    read(eyeDefinitions.left.cornerImageRight),
  ]);
  const faceHorizontalAxis = normalize(subtract(imageRightEye, imageLeftEye));

  if (!leftEye || !rightEye || faceWidth < minimumFeatureSpan || !faceHorizontalAxis) {
    return null;
  }

  const faceDownAxis = { x: -faceHorizontalAxis.y, y: faceHorizontalAxis.x, z: 0 };
  const mouthCenter = averagePoints([read(13), read(14)]);
  const mouthCorners = averagePoints([read(61), read(291)]);
  const mouthCornerLift = dot(subtract(mouthCenter, mouthCorners), faceDownAxis);
  const features: FaceFeatures = {
    eyes: {
      left: leftEye,
      right: rightEye,
    },
    mouthCornerLiftRatio: mouthCornerLift / Math.max(mouthWidth, minimumFeatureSpan),
    mouthOpenRatio: mouthOpen / faceWidth,
    mouthWidthRatio: mouthWidth / faceWidth,
  };

  return allNumbersFinite(features) ? features : null;
}

/** Measures one eye in its roll-aligned local coordinate system. */
function extractEyeFeatures(
  definition: EyeDefinition,
  read: (index: number) => Point,
): EyeFeatures | null {
  const imageLeftCorner = read(definition.cornerImageLeft);
  const imageRightCorner = read(definition.cornerImageRight);
  const eyeAxisVector = subtract(imageRightCorner, imageLeftCorner);
  const eyeWidth = magnitude(eyeAxisVector);
  const horizontalAxis = normalize(eyeAxisVector);
  if (eyeWidth < minimumFeatureSpan || !horizontalAxis) {
    return null;
  }

  let downAxis = { x: -horizontalAxis.y, y: horizontalAxis.x, z: 0 };
  const upperLid = averagePoints(definition.upperLid.map(read));
  const lowerLid = averagePoints(definition.lowerLid.map(read));
  if (dot(subtract(lowerLid, upperLid), downAxis) < 0) {
    downAxis = scale(downAxis, -1);
  }

  const irisCenter = read(definition.irisCenter);
  const eyeCenter = averagePoints([imageLeftCorner, imageRightCorner]);
  const irisHeight = calculateIrisHeight(definition.irisRing, read);
  const aperture =
    definition.opennessPairs.reduce(
      (total, [upperIndex, lowerIndex]) => total + distance(read(upperIndex), read(lowerIndex)),
      0,
    ) / definition.opennessPairs.length;
  const browCenter = averagePoints(definition.brow.map(read));
  const gazeVertical = dot(subtract(irisCenter, eyeCenter), downAxis) / eyeWidth;
  const result: EyeFeatures = {
    apertureToIrisHeightRatio: aperture / irisHeight,
    browGapToEyeWidthRatio: distance(browCenter, upperLid) / eyeWidth,
    gazeBottom: dot(subtract(lowerLid, eyeCenter), downAxis) / eyeWidth,
    gazeHorizontal: dot(subtract(irisCenter, imageLeftCorner), horizontalAxis) / eyeWidth,
    gazeTop: dot(subtract(upperLid, eyeCenter), downAxis) / eyeWidth,
    gazeVertical,
    irisHeightToEyeWidthRatio: irisHeight / eyeWidth,
  };

  return allNumbersFinite(result) ? result : null;
}

/** Maps eye-local iris displacement to the requested viewer-relative [-1, 1] gaze range. */
function calculateEyeGaze(current: EyeFeatures, baseline: EyeFeatures) {
  const horizontalDelta = current.gazeHorizontal - baseline.gazeHorizontal;
  const horizontalTravel =
    horizontalDelta < 0 ? baseline.gazeHorizontal : 1 - baseline.gazeHorizontal;
  const verticalDelta = current.gazeVertical - baseline.gazeVertical;
  const verticalTravel =
    verticalDelta < 0
      ? baseline.gazeVertical - baseline.gazeTop
      : baseline.gazeBottom - baseline.gazeVertical;

  return {
    horizontal: clamp(horizontalDelta / Math.max(horizontalTravel, minimumFeatureSpan), -1, 1),
    // Image-local down is positive, while the requested public value uses -1 for looking down.
    vertical: clamp(-verticalDelta / Math.max(verticalTravel, minimumFeatureSpan), -1, 1),
  };
}

/**
 * Converts pitch-stable brow displacement into the rest pose's iris-height units.
 *
 * Current-frame iris height can visibly foreshorten when the head pitches. Measuring the 3D brow
 * gap and eye width together, then converting with the baseline iris ratio, avoids interpreting
 * that iris foreshortening as eyebrow motion.
 */
function calculateEyebrowOpen(current: EyeFeatures, baseline: EyeFeatures): number {
  const eyeWidthRelativeChange = current.browGapToEyeWidthRatio - baseline.browGapToEyeWidthRatio;
  return safeRatio(eyeWidthRelativeChange, baseline.irisHeightToEyeWidthRatio);
}

/** Estimates iris height from the opposite vertical ring points. */
function calculateIrisHeight(
  ringIndices: readonly number[],
  read: (index: number) => Point,
): number {
  const upper = ringIndices[1];
  const lower = ringIndices[3];
  if (upper === undefined || lower === undefined) {
    return minimumFeatureSpan;
  }
  return Math.max(distance(read(upper), read(lower)), minimumFeatureSpan);
}

/** Reads one x/y/z record and converts X/Z into the same image-height units as Y. */
function readPoint(landmarks: Float32Array, index: number, aspectRatio: number): Point {
  const offset = index * landmarkValueCount;
  return {
    x: (landmarks[offset] ?? Number.NaN) * aspectRatio,
    y: landmarks[offset + 1] ?? Number.NaN,
    z: (landmarks[offset + 2] ?? Number.NaN) * aspectRatio,
  };
}

/** Returns the center of a landmark collection. */
function averagePoints(points: Point[]): Point {
  const divisor = Math.max(points.length, 1);
  return {
    x: points.reduce((total, point) => total + point.x, 0) / divisor,
    y: points.reduce((total, point) => total + point.y, 0) / divisor,
    z: points.reduce((total, point) => total + point.z, 0) / divisor,
  };
}

/** Subtracts two small vectors without introducing a general math dependency. */
function subtract(first: Point, second: Point): Point {
  return {
    x: first.x - second.x,
    y: first.y - second.y,
    z: first.z - second.z,
  };
}

/** Scales a small vector by one scalar. */
function scale(point: Point, multiplier: number): Point {
  return {
    x: point.x * multiplier,
    y: point.y * multiplier,
    z: point.z * multiplier,
  };
}

/** Calculates a three-dimensional dot product. */
function dot(first: Point, second: Point): number {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

/** Calculates vector length in aspect-corrected landmark space. */
function magnitude(point: Point): number {
  return Math.hypot(point.x, point.y, point.z);
}

/** Calculates the aspect-corrected three-dimensional distance between two landmarks. */
function distance(first: Point, second: Point): number {
  return magnitude(subtract(first, second));
}

/** Returns a unit vector, or null when the source geometry has collapsed. */
function normalize(point: Point): Point | null {
  const length = magnitude(point);
  return length < minimumFeatureSpan ? null : scale(point, 1 / length);
}

/** Divides while protecting public values from malformed or collapsed baseline geometry. */
function safeRatio(numerator: number, denominator: number): number {
  return numerator / Math.max(Math.abs(denominator), minimumFeatureSpan);
}

/** Bounds one public signal to its documented range. */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

/** Recursively verifies the compact feature object before it becomes calibration state. */
function allNumbersFinite(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (!value || typeof value !== "object") {
    return false;
  }
  return Object.values(value).every(allNumbersFinite);
}
