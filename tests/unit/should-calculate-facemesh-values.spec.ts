import { performance } from "node:perf_hooks";
import { expect, test } from "playwright/test";
import {
  calculateFacemeshValues,
  createFacemeshRestBaseline,
} from "../../src/facemeshCalc/facemeshCalculatedValues";

const videoSize = { videoWidth: 640, videoHeight: 480 };

test.describe("Facemesh calculated values", () => {
  test("should make a neutral rest snapshot the baseline for every relative signal", () => {
    const landmarks = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const values = calculateFacemeshValues({
      baseline,
      landmarks,
      mirrored: false,
      ...videoSize,
    });

    expect(values).not.toBeNull();
    expect(values?.eyes.open.left).toBeCloseTo(1, 5);
    expect(values?.eyes.open.right).toBeCloseTo(1, 5);
    expect(values?.eyes.gaze.horizontal).toBeCloseTo(0, 5);
    expect(values?.eyes.gaze.vertical).toBeCloseTo(0, 5);
    expect(values?.eyebrows.open.left).toBeCloseTo(0, 5);
    expect(values?.eyebrows.open.right).toBeCloseTo(0, 5);
    expect(values?.mouth.width).toBeCloseTo(1, 5);
    expect(values?.mouth.open).toBeCloseTo(0, 5);
    expect(values?.mouth.smiling).toBeCloseTo(0, 5);
  });

  test("should derive expressive values without the blendshape model", () => {
    const neutral = createFaceLandmarks({});
    const expressive = createFaceLandmarks({
      browRaise: 0.025,
      eyeOpenMultiplier: 1.7,
      gazeX: -0.035,
      gazeY: -0.012,
      mouthOpen: 0.08,
      mouthSmile: 0.025,
      mouthWidthMultiplier: 1.25,
    });
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const values = calculateFacemeshValues({
      baseline,
      landmarks: expressive,
      mirrored: false,
      ...videoSize,
    });

    expect(values).not.toBeNull();
    expect(values?.eyes.open.left).toBeGreaterThan(1.5);
    expect(values?.eyes.open.right).toBeGreaterThan(1.5);
    expect(values?.eyes.gaze.horizontal).toBeLessThan(-0.1);
    expect(values?.eyes.gaze.vertical).toBeGreaterThan(0.1);
    expect(values?.eyebrows.open.left).toBeGreaterThan(0.5);
    expect(values?.eyebrows.open.right).toBeGreaterThan(0.5);
    expect(values?.mouth.width).toBeGreaterThan(1.2);
    expect(values?.mouth.open).toBeGreaterThan(0.3);
    expect(values?.mouth.smiling).toBeGreaterThan(0.5);
  });

  test("should apply the horizontal gaze and mouth-open sensitivity factors", () => {
    const neutral = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const values = calculateFacemeshValues({
      baseline,
      landmarks: createFaceLandmarks({
        gazeX: 0.01,
        mouthOpen: 0.08,
      }),
      mirrored: false,
      ...videoSize,
    });

    expect(values?.eyes.gaze.horizontal).toBeCloseTo(0.342857, 5);
    expect(values?.mouth.open).toBeCloseTo(0.466667, 5);
  });

  test("should calibrate eye opening from aperture relative to iris height", () => {
    const neutral = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const widerEyeValues = calculateFacemeshValues({
      baseline,
      landmarks: createFaceLandmarks({ eyeWidthMultiplier: 1.4 }),
      mirrored: false,
      ...videoSize,
    });
    const proportionallyScaledValues = calculateFacemeshValues({
      baseline,
      landmarks: createFaceLandmarks({
        eyeOpenMultiplier: 1.5,
        irisHeightMultiplier: 1.5,
      }),
      mirrored: false,
      ...videoSize,
    });

    expect(widerEyeValues?.eyes.open.left).toBeCloseTo(1, 5);
    expect(widerEyeValues?.eyes.open.right).toBeCloseTo(1, 5);
    expect(proportionallyScaledValues?.eyes.open.left).toBeCloseTo(1, 5);
    expect(proportionallyScaledValues?.eyes.open.right).toBeCloseTo(1, 5);
  });

  test("should keep eyebrow opening neutral when pitch foreshortens the current iris", () => {
    const neutral = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const values = calculateFacemeshValues({
      baseline,
      landmarks: createFaceLandmarks({ irisHeightMultiplier: 0.65 }),
      mirrored: false,
      ...videoSize,
    });

    expect(values?.eyebrows.open.left).toBeCloseTo(0, 5);
    expect(values?.eyebrows.open.right).toBeCloseTo(0, 5);
  });

  test("should apply the eyebrow-open sensitivity factor", () => {
    const neutral = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const values = calculateFacemeshValues({
      baseline,
      landmarks: createFaceLandmarks({ browRaise: 0.025 }),
      mirrored: false,
      ...videoSize,
    });

    expect(values?.eyebrows.open.left).toBeCloseTo(1.458333, 5);
    expect(values?.eyebrows.open.right).toBeCloseTo(1.458333, 5);
  });

  test("should ignore translation and uniform distance changes", () => {
    const neutral = createFaceLandmarks({});
    const expressive = createFaceLandmarks({
      browRaise: 0.02,
      eyeOpenMultiplier: 1.4,
      mouthOpen: 0.05,
      mouthWidthMultiplier: 1.15,
    });
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }

    const originalValues = calculateFacemeshValues({
      baseline,
      landmarks: expressive,
      mirrored: false,
      ...videoSize,
    });
    const transformedBaseline = createFacemeshRestBaseline({
      landmarks: transformLandmarks(neutral, 1.8, 0.14, -0.09),
      ...videoSize,
    });
    expect(transformedBaseline).not.toBeNull();
    if (!transformedBaseline) {
      return;
    }
    const transformedValues = calculateFacemeshValues({
      baseline: transformedBaseline,
      landmarks: transformLandmarks(expressive, 1.8, 0.14, -0.09),
      mirrored: false,
      ...videoSize,
    });

    expect(transformedValues?.eyes.open.left).toBeCloseTo(originalValues?.eyes.open.left ?? 0, 5);
    expect(transformedValues?.eyebrows.open.right).toBeCloseTo(
      originalValues?.eyebrows.open.right ?? 0,
      5,
    );
    expect(transformedValues?.mouth.open).toBeCloseTo(originalValues?.mouth.open ?? 0, 5);
  });

  test("should flip only horizontal gaze when the viewer preview is mirrored", () => {
    const neutral = createFaceLandmarks({});
    const lookingImageRight = createFaceLandmarks({ gazeX: 0.035 });
    const baseline = createFacemeshRestBaseline({ landmarks: neutral, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }
    const unmirrored = calculateFacemeshValues({
      baseline,
      landmarks: lookingImageRight,
      mirrored: false,
      ...videoSize,
    });
    const mirrored = calculateFacemeshValues({
      baseline,
      landmarks: lookingImageRight,
      mirrored: true,
      ...videoSize,
    });

    expect(unmirrored?.eyes.gaze.horizontal).toBeGreaterThan(0);
    expect(mirrored?.eyes.gaze.horizontal).toBeCloseTo(-(unmirrored?.eyes.gaze.horizontal ?? 0), 5);
    expect(mirrored?.eyes.gaze.vertical).toBeCloseTo(unmirrored?.eyes.gaze.vertical ?? 0, 5);
  });

  test("should reject incomplete geometry and stay comfortably below the 10 ms budget", () => {
    expect(
      createFacemeshRestBaseline({
        landmarks: new Float32Array(30),
        ...videoSize,
      }),
    ).toBeNull();

    const landmarks = createFaceLandmarks({});
    const baseline = createFacemeshRestBaseline({ landmarks, ...videoSize });
    expect(baseline).not.toBeNull();
    if (!baseline) {
      return;
    }
    const startedAt = performance.now();
    for (let index = 0; index < 5_000; index += 1) {
      calculateFacemeshValues({
        baseline,
        landmarks,
        mirrored: false,
        ...videoSize,
      });
    }
    const averageMilliseconds = (performance.now() - startedAt) / 5_000;
    expect(averageMilliseconds).toBeLessThan(2);
  });
});

/** Builds the selected MediaPipe face points around a stable frontal neutral geometry. */
function createFaceLandmarks({
  browRaise = 0,
  eyeOpenMultiplier = 1,
  eyeWidthMultiplier = 1,
  gazeX = 0,
  gazeY = 0,
  irisHeightMultiplier = 1,
  mouthOpen = 0,
  mouthSmile = 0,
  mouthWidthMultiplier = 1,
}: {
  browRaise?: number;
  eyeOpenMultiplier?: number;
  eyeWidthMultiplier?: number;
  gazeX?: number;
  gazeY?: number;
  irisHeightMultiplier?: number;
  mouthOpen?: number;
  mouthSmile?: number;
  mouthWidthMultiplier?: number;
}): Float32Array {
  const points: Array<[number, number, number]> = Array.from({ length: 478 }, () => [0.5, 0.5, 0]);
  const set = (index: number, x: number, y: number, z = 0): void => {
    points[index] = [x, y, z];
  };

  set(234, 0.22, 0.5);
  set(454, 0.78, 0.5);
  setEye({
    set,
    imageLeftCorner: 33,
    imageRightCorner: 133,
    centerX: 0.38,
    upperIndices: [158, 159, 160],
    lowerIndices: [153, 145, 144],
    browIndices: [70, 63, 105, 66, 107],
    irisCenterIndex: 468,
    irisRingIndices: [469, 470, 471, 472],
    browRaise,
    eyeOpenMultiplier,
    eyeWidthMultiplier,
    gazeX,
    gazeY,
    irisHeightMultiplier,
  });
  setEye({
    set,
    imageLeftCorner: 362,
    imageRightCorner: 263,
    centerX: 0.62,
    upperIndices: [385, 386, 387],
    lowerIndices: [380, 374, 373],
    browIndices: [300, 293, 334, 296, 336],
    irisCenterIndex: 473,
    irisRingIndices: [474, 475, 476, 477],
    browRaise,
    eyeOpenMultiplier,
    eyeWidthMultiplier,
    gazeX,
    gazeY,
    irisHeightMultiplier,
  });

  const neutralHalfMouthWidth = 0.09;
  const halfMouthWidth = neutralHalfMouthWidth * mouthWidthMultiplier;
  set(61, 0.5 - halfMouthWidth, 0.68 - mouthSmile);
  set(291, 0.5 + halfMouthWidth, 0.68 - mouthSmile);
  set(13, 0.5, 0.68 - mouthOpen / 2);
  set(14, 0.5, 0.68 + mouthOpen / 2);
  return Float32Array.from(points.flat());
}

/** Writes one eye with configurable lid, brow, and iris motion. */
function setEye({
  set,
  imageLeftCorner,
  imageRightCorner,
  centerX,
  upperIndices,
  lowerIndices,
  browIndices,
  irisCenterIndex,
  irisRingIndices,
  browRaise,
  eyeOpenMultiplier,
  eyeWidthMultiplier,
  gazeX,
  gazeY,
  irisHeightMultiplier,
}: {
  set: (index: number, x: number, y: number, z?: number) => void;
  imageLeftCorner: number;
  imageRightCorner: number;
  centerX: number;
  upperIndices: number[];
  lowerIndices: number[];
  browIndices: number[];
  irisCenterIndex: number;
  irisRingIndices: number[];
  browRaise: number;
  eyeOpenMultiplier: number;
  eyeWidthMultiplier: number;
  gazeX: number;
  gazeY: number;
  irisHeightMultiplier: number;
}): void {
  const centerY = 0.4;
  const halfWidth = 0.07 * eyeWidthMultiplier;
  const halfOpening = 0.012 * eyeOpenMultiplier;
  set(imageLeftCorner, centerX - halfWidth, centerY);
  set(imageRightCorner, centerX + halfWidth, centerY);
  upperIndices.forEach((index) => {
    set(index, centerX, centerY - halfOpening);
  });
  lowerIndices.forEach((index) => {
    set(index, centerX, centerY + halfOpening);
  });
  browIndices.forEach((index) => {
    set(index, centerX, centerY - 0.055 - browRaise);
  });
  set(irisCenterIndex, centerX + gazeX, centerY + gazeY);
  const ring = [
    [centerX - 0.012 + gazeX, centerY + gazeY],
    [centerX + gazeX, centerY - 0.012 * irisHeightMultiplier + gazeY],
    [centerX + 0.012 + gazeX, centerY + gazeY],
    [centerX + gazeX, centerY + 0.012 * irisHeightMultiplier + gazeY],
  ];
  irisRingIndices.forEach((index, ringIndex) => {
    const point = ring[ringIndex] ?? [centerX, centerY];
    set(index, point[0] ?? centerX, point[1] ?? centerY);
  });
}

/** Applies camera-like translation and scale to every normalized landmark. */
function transformLandmarks(
  landmarks: Float32Array,
  multiplier: number,
  translateX: number,
  translateY: number,
): Float32Array {
  const transformed = new Float32Array(landmarks.length);
  for (let index = 0; index < landmarks.length; index += 3) {
    transformed[index] = (landmarks[index] ?? 0) * multiplier + translateX;
    transformed[index + 1] = (landmarks[index + 1] ?? 0) * multiplier + translateY;
    transformed[index + 2] = (landmarks[index + 2] ?? 0) * multiplier;
  }
  return transformed;
}
