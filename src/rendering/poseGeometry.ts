import { POSE_LANDMARK_VALUE_COUNT } from "../pose/poseLandmarkerMessages";

export interface PoseLineTopology {
  connectionPairs: Uint16Array;
  indices: Uint32Array;
  positions: Float32Array;
  uvs: Float32Array;
}

export interface PoseProjection {
  height: number;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
  width: number;
}

export interface ProjectedPoseLandmark {
  visibility: number;
  x: number;
  y: number;
}

const lineThickness = 2.2;
const minimumRenderedVisibility = 0.05;

/** Creates stable triangle geometry whose quads represent pose skeleton connections. */
export function buildPoseLineTopology(connectionPairs: Uint16Array): PoseLineTopology {
  const segmentCount = Math.floor(connectionPairs.length / 2);
  const positions = new Float32Array(segmentCount * 8);
  const uvs = new Float32Array(segmentCount * 8);
  const indices = new Uint32Array(segmentCount * 6);

  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const vertexOffset = segmentIndex * 4;
    const valueOffset = segmentIndex * 8;
    const indexOffset = segmentIndex * 6;
    uvs.set([0, 0, 1, 0, 1, 1, 0, 1], valueOffset);
    indices.set(
      [
        vertexOffset,
        vertexOffset + 1,
        vertexOffset + 2,
        vertexOffset,
        vertexOffset + 2,
        vertexOffset + 3,
      ],
      indexOffset,
    );
  }

  return {
    connectionPairs,
    indices,
    positions,
    uvs,
  };
}

/** Projects one normalized landmark into the contained webcam viewport. */
export function projectPoseLandmark({
  landmarkIndex,
  landmarks,
  projection,
}: {
  landmarkIndex: number;
  landmarks: Float32Array;
  projection: PoseProjection;
}): ProjectedPoseLandmark {
  const viewport = calculateContainedViewport(projection);
  const landmarkOffset = landmarkIndex * POSE_LANDMARK_VALUE_COUNT;
  const normalizedX = landmarks[landmarkOffset] ?? 0;
  const normalizedY = landmarks[landmarkOffset + 1] ?? 0;

  return {
    x:
      viewport.offsetX +
      (projection.mirrored ? 1 - normalizedX : normalizedX) * viewport.renderedWidth,
    y: viewport.offsetY + normalizedY * viewport.renderedHeight,
    visibility: landmarks[landmarkOffset + 3] ?? 0,
  };
}

/** Projects skeleton connections into existing vertex storage without rebuilding topology. */
export function writePoseLinePositions({
  landmarks,
  projection,
  target,
  topology,
}: {
  landmarks: Float32Array;
  projection: PoseProjection;
  target: Float32Array;
  topology: PoseLineTopology;
}): void {
  const segmentCount = Math.floor(topology.connectionPairs.length / 2);

  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const connectionOffset = segmentIndex * 2;
    const firstIndex = topology.connectionPairs[connectionOffset] ?? 0;
    const secondIndex = topology.connectionPairs[connectionOffset + 1] ?? 0;
    const first = projectPoseLandmark({ landmarkIndex: firstIndex, landmarks, projection });
    const second = projectPoseLandmark({ landmarkIndex: secondIndex, landmarks, projection });
    const positionOffset = segmentIndex * 8;

    if (
      first.visibility < minimumRenderedVisibility ||
      second.visibility < minimumRenderedVisibility
    ) {
      target.set(
        [first.x, first.y, first.x, first.y, first.x, first.y, first.x, first.y],
        positionOffset,
      );
      continue;
    }

    const deltaX = second.x - first.x;
    const deltaY = second.y - first.y;
    const length = Math.hypot(deltaX, deltaY);
    const halfThickness = lineThickness / 2;
    const normalX = length > 0 ? (-deltaY / length) * halfThickness : 0;
    const normalY = length > 0 ? (deltaX / length) * halfThickness : 0;

    target.set(
      [
        first.x + normalX,
        first.y + normalY,
        second.x + normalX,
        second.y + normalY,
        second.x - normalX,
        second.y - normalY,
        first.x - normalX,
        first.y - normalY,
      ],
      positionOffset,
    );
  }
}

/** Calculates the same object-fit contain rectangle used by the webcam video element. */
function calculateContainedViewport(projection: PoseProjection): {
  offsetX: number;
  offsetY: number;
  renderedHeight: number;
  renderedWidth: number;
} {
  const safeVideoWidth = Math.max(projection.videoWidth, 1);
  const safeVideoHeight = Math.max(projection.videoHeight, 1);
  const scale = Math.min(projection.width / safeVideoWidth, projection.height / safeVideoHeight);
  const renderedWidth = safeVideoWidth * scale;
  const renderedHeight = safeVideoHeight * scale;

  return {
    offsetX: (projection.width - renderedWidth) / 2,
    offsetY: (projection.height - renderedHeight) / 2,
    renderedHeight,
    renderedWidth,
  };
}
