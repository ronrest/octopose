import { expect, test } from "playwright/test";
import { calculatePoseHeadPoseSignals } from "../../src/pose/poseHeadPoseMetrics";
import {
  calculateRelativeHeadPose,
  calculateViewerHeadCenter,
} from "../../src/simpleface/headPoseMetrics";

test.describe("Pose head metrics", () => {
  test("should derive centered neutral signals from the sparse face landmarks", () => {
    const signals = calculatePoseHeadPoseSignals({
      landmarks: createPoseLandmarks({}),
      videoWidth: 640,
      videoHeight: 480,
    });

    expect(signals).not.toBeNull();
    expect(signals?.centerX).toBeCloseTo(0.5, 5);
    expect(signals?.centerY).toBeCloseTo(0.2, 5);
    expect(signals?.rollRadians).toBeCloseTo(0, 5);
    expect(signals?.yawRatio).toBeCloseTo(0, 5);
    expect(signals?.pitchRatio).toBeCloseTo(0.25, 5);
  });

  test("should map head center from the displayed viewer's perspective", () => {
    const signals = calculatePoseHeadPoseSignals({
      landmarks: createPoseLandmarks({ centerX: 0.75, centerY: 0.48 }),
      videoWidth: 640,
      videoHeight: 480,
    });

    expect(signals).not.toBeNull();
    if (!signals) {
      return;
    }
    const unmirroredCenter = calculateViewerHeadCenter({ mirrored: false, signals });
    const mirroredCenter = calculateViewerHeadCenter({ mirrored: true, signals });
    expect(unmirroredCenter.x).toBeCloseTo(0.5, 5);
    expect(unmirroredCenter.y).toBeCloseTo(0.04, 5);
    expect(mirroredCenter.x).toBeCloseTo(-0.5, 5);
    expect(mirroredCenter.y).toBeCloseTo(0.04, 5);
  });

  test("should recover roll-levelled yaw and pitch changes relative to neutral", () => {
    const baseline = calculatePoseHeadPoseSignals({
      landmarks: createPoseLandmarks({}),
      videoWidth: 640,
      videoHeight: 480,
    });
    const current = calculatePoseHeadPoseSignals({
      landmarks: createPoseLandmarks({
        pitchRatio: 0.15,
        rollDegrees: 15,
        yawRatio: 0.1,
      }),
      videoWidth: 640,
      videoHeight: 480,
    });

    expect(baseline).not.toBeNull();
    expect(current).not.toBeNull();
    if (!baseline || !current) {
      return;
    }
    const metrics = calculateRelativeHeadPose({ baseline, current });
    expect(metrics.rollDegrees).toBeCloseTo(15, 3);
    expect(metrics.yawDegrees).toBeCloseTo(19, 3);
    expect(metrics.pitchDegrees).toBeCloseTo(7, 3);
  });

  test("should reject low-visibility and degenerate facial geometry", () => {
    const lowVisibility = createPoseLandmarks({});
    lowVisibility[7 * 4 + 3] = 0.05;
    expect(
      calculatePoseHeadPoseSignals({
        landmarks: lowVisibility,
        videoWidth: 640,
        videoHeight: 480,
      }),
    ).toBeNull();

    const degenerate = createPoseLandmarks({});
    for (const index of [4, 5, 6]) {
      degenerate[index * 4] = degenerate[2 * 4] ?? 0;
      degenerate[index * 4 + 1] = degenerate[2 * 4 + 1] ?? 0;
    }
    expect(
      calculatePoseHeadPoseSignals({
        landmarks: degenerate,
        videoWidth: 640,
        videoHeight: 480,
      }),
    ).toBeNull();
  });
});

/** Creates a complete pose while expressing face geometry in aspect-corrected image units. */
function createPoseLandmarks({
  centerX = 0.5,
  centerY = 0.2,
  pitchRatio = 0.25,
  rollDegrees = 0,
  yawRatio = 0,
}: {
  centerX?: number;
  centerY?: number;
  pitchRatio?: number;
  rollDegrees?: number;
  yawRatio?: number;
}): Float32Array {
  const aspectRatio = 640 / 480;
  const correctedCenterX = centerX * aspectRatio;
  const eyeY = centerY - 0.04;
  const mouthY = centerY + 0.04;
  const earHalfSpan = 0.1 * aspectRatio;
  const eyeHalfSpan = 0.05 * aspectRatio;
  const rollRadians = (rollDegrees * Math.PI) / 180;
  const points: Array<[number, number, number, number]> = Array.from({ length: 33 }, () => [
    centerX,
    centerY,
    0,
    0.96,
  ]);
  const rotate = (x: number, y: number): [number, number] => {
    const deltaX = x - correctedCenterX;
    const deltaY = y - eyeY;
    return [
      correctedCenterX + Math.cos(rollRadians) * deltaX - Math.sin(rollRadians) * deltaY,
      eyeY + Math.sin(rollRadians) * deltaX + Math.cos(rollRadians) * deltaY,
    ];
  };
  const setCorrectedPoint = (index: number, x: number, y: number): void => {
    const [rotatedX, rotatedY] = rotate(x, y);
    points[index] = [rotatedX / aspectRatio, rotatedY, 0, 0.96];
  };

  setCorrectedPoint(
    0,
    correctedCenterX + yawRatio * earHalfSpan * 2,
    eyeY + pitchRatio * (mouthY - eyeY),
  );
  for (const index of [1, 2, 3]) {
    setCorrectedPoint(index, correctedCenterX - eyeHalfSpan, eyeY);
  }
  for (const index of [4, 5, 6]) {
    setCorrectedPoint(index, correctedCenterX + eyeHalfSpan, eyeY);
  }
  setCorrectedPoint(7, correctedCenterX - earHalfSpan, centerY);
  setCorrectedPoint(8, correctedCenterX + earHalfSpan, centerY);
  setCorrectedPoint(9, correctedCenterX - eyeHalfSpan * 0.45, mouthY);
  setCorrectedPoint(10, correctedCenterX + eyeHalfSpan * 0.45, mouthY);
  return Float32Array.from(points.flat());
}
