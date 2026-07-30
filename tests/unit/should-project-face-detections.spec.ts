import { expect, test } from "playwright/test";
import {
  createContainedVideoViewport,
  projectFacePoint,
  projectFaceRectangle,
} from "../../src/rendering/faceDetectionProjection";

const letterboxedProjection = {
  width: 1_000,
  height: 1_000,
  videoWidth: 640,
  videoHeight: 480,
  mirrored: false,
};

test.describe("simple face detection projection", () => {
  test("should match a contained webcam viewport", () => {
    expect(createContainedVideoViewport(letterboxedProjection)).toEqual({
      width: 1_000,
      height: 750,
      offsetX: 0,
      offsetY: 125,
    });
    expect(
      projectFacePoint({
        normalizedX: 0.25,
        normalizedY: 0.5,
        projection: letterboxedProjection,
      }),
    ).toEqual({ x: 250, y: 500 });
  });

  test("should mirror points and preserve the mirrored box's left edge", () => {
    const mirroredProjection = { ...letterboxedProjection, mirrored: true };

    expect(
      projectFacePoint({
        normalizedX: 0.25,
        normalizedY: 0.5,
        projection: mirroredProjection,
      }),
    ).toEqual({ x: 750, y: 500 });
    expect(
      projectFaceRectangle({
        normalizedX: 0.2,
        normalizedY: 0.1,
        normalizedWidth: 0.3,
        normalizedHeight: 0.5,
        projection: mirroredProjection,
      }),
    ).toEqual({
      x: 500,
      y: 200,
      width: 300,
      height: 375,
    });
  });
});
