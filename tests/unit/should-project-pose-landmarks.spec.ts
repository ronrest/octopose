import { expect, test } from "playwright/test";
import {
  buildPoseLineTopology,
  projectPoseLandmark,
  writePoseLinePositions,
} from "../../src/rendering/poseGeometry";

test.describe("Pose landmark projection", () => {
  test("should match a contained video and mirror normalized landmarks", () => {
    const landmarks = Float32Array.from([0.25, 0.5, -0.1, 0.9, 0.75, 0.5, 0.1, 0.8]);
    const projection = {
      width: 100,
      height: 100,
      videoWidth: 200,
      videoHeight: 100,
      mirrored: false,
    };

    expect(projectPoseLandmark({ landmarkIndex: 0, landmarks, projection })).toEqual({
      x: 25,
      y: 50,
      visibility: expect.closeTo(0.9, 5),
    });

    expect(
      projectPoseLandmark({
        landmarkIndex: 0,
        landmarks,
        projection: { ...projection, mirrored: true },
      }),
    ).toEqual({
      x: 75,
      y: 50,
      visibility: expect.closeTo(0.9, 5),
    });
  });

  test("should update stable line quads and collapse invisible connections", () => {
    const topology = buildPoseLineTopology(Uint16Array.from([0, 1]));
    const projection = {
      width: 100,
      height: 100,
      videoWidth: 200,
      videoHeight: 100,
      mirrored: false,
    };
    const visibleLandmarks = Float32Array.from([0.25, 0.5, -0.1, 0.9, 0.75, 0.5, 0.1, 0.8]);

    writePoseLinePositions({
      landmarks: visibleLandmarks,
      projection,
      target: topology.positions,
      topology,
    });

    expect(Array.from(topology.positions)).toEqual([
      25, 51.099998474121094, 75, 51.099998474121094, 75, 48.900001525878906, 25,
      48.900001525878906,
    ]);

    const hiddenLandmarks = Float32Array.from([0.25, 0.5, -0.1, 0.01, 0.75, 0.5, 0.1, 0.8]);
    writePoseLinePositions({
      landmarks: hiddenLandmarks,
      projection,
      target: topology.positions,
      topology,
    });

    expect(Array.from(topology.positions)).toEqual([25, 50, 25, 50, 25, 50, 25, 50]);
  });
});
