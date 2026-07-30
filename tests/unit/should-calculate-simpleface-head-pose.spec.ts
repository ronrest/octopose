import { expect, test } from "playwright/test";
import {
  calculateHeadPoseSignals,
  calculateRelativeHeadPose,
  calculateViewerHeadCenter,
  smoothHeadPoseMetrics,
} from "../../src/simpleface/headPoseMetrics";

test.describe("Simple Face head pose metrics", () => {
  test("should calculate neutral signals from the largest face", () => {
    const detections = Float32Array.from([
      ...createFaceRecord({ x: 0.05, y: 0.1, width: 0.2, height: 0.3 }),
      ...createFaceRecord({ x: 0.2, y: 0.15, width: 0.5, height: 0.6 }),
    ]);

    const signals = calculateHeadPoseSignals({
      detections,
      videoWidth: 640,
      videoHeight: 480,
    });

    expect(signals).not.toBeNull();
    expect(signals?.centerX).toBeCloseTo(0.45, 5);
    expect(signals?.centerY).toBeCloseTo(0.45, 5);
    expect(signals?.rollRadians).toBeCloseTo(0, 5);
    expect(signals?.yawRatio).toBeCloseTo(0, 5);
    expect(signals?.pitchRatio).toBeCloseTo(0.4, 5);
  });

  test("should map head center into viewer-facing coordinates", () => {
    const signals = {
      centerX: 1,
      centerY: 0,
      rollRadians: 0,
      yawRatio: 0,
      pitchRatio: 0.4,
    };

    expect(calculateViewerHeadCenter({ mirrored: false, signals })).toEqual({ x: 1, y: 1 });
    expect(calculateViewerHeadCenter({ mirrored: true, signals })).toEqual({ x: -1, y: 1 });
    expect(
      calculateViewerHeadCenter({
        mirrored: false,
        signals: { ...signals, centerX: 0, centerY: 1 },
      }),
    ).toEqual({ x: -1, y: -1 });
    expect(
      calculateViewerHeadCenter({
        mirrored: false,
        signals: { ...signals, centerX: 0.5, centerY: 0.5 },
      }),
    ).toEqual({ x: 0, y: 0 });
  });

  test("should produce neutral-relative rotation estimates", () => {
    const baseline = {
      centerX: 0.5,
      centerY: 0.5,
      rollRadians: 0,
      yawRatio: 0,
      pitchRatio: 0.4,
    };
    const metrics = calculateRelativeHeadPose({
      baseline,
      current: {
        centerX: 0.53,
        centerY: 0.46,
        rollRadians: Math.PI / 12,
        yawRatio: 0.1,
        pitchRatio: 0.3,
      },
    });

    expect(metrics.rollDegrees).toBeCloseTo(15, 5);
    expect(metrics.yawDegrees).toBeCloseTo(19, 5);
    expect(metrics.pitchDegrees).toBeCloseTo(7, 5);
  });

  test("should smooth changes and reject degenerate feature spans", () => {
    const previous = {
      rollDegrees: 0,
      yawDegrees: 0,
      pitchDegrees: 0,
    };
    const smoothed = smoothHeadPoseMetrics({
      previous,
      current: {
        ...previous,
        rollDegrees: 20,
        yawDegrees: -30,
      },
      response: 0.25,
    });
    expect(smoothed.rollDegrees).toBeCloseTo(5, 5);
    expect(smoothed.yawDegrees).toBeCloseTo(-7.5, 5);

    const degenerate = createFaceRecord({ x: 0.2, y: 0.2, width: 0.4, height: 0.5 });
    degenerate[8] = degenerate[6] ?? 0;
    degenerate[9] = degenerate[7] ?? 0;
    expect(
      calculateHeadPoseSignals({
        detections: Float32Array.from(degenerate),
        videoWidth: 640,
        videoHeight: 480,
      }),
    ).toBeNull();
  });
});

/** Creates a complete 18-float detection with a neutral six-point face layout. */
function createFaceRecord({
  height,
  width,
  x,
  y,
}: {
  height: number;
  width: number;
  x: number;
  y: number;
}): number[] {
  return [
    x,
    y,
    width,
    height,
    0,
    0.95,
    x + width * 0.3,
    y + height * 0.3,
    x + width * 0.7,
    y + height * 0.3,
    x + width * 0.5,
    y + height * 0.42,
    x + width * 0.5,
    y + height * 0.6,
    x + width * 0.08,
    y + height * 0.42,
    x + width * 0.92,
    y + height * 0.42,
  ];
}
