import type { FaceConnectorKind, FaceConnectorSet } from "../facemesh/faceLandmarkerMessages";

export interface FaceMeshStyle {
  alpha: number;
  color: number;
  thickness: number;
}

export interface FaceMeshLineTopology {
  connectorPairs: Uint16Array;
  indices: Uint32Array;
  positions: Float32Array;
  style: FaceMeshStyle;
  uvs: Float32Array;
}

interface FaceMeshProjection {
  height: number;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
  width: number;
}

const connectorStyles: Record<FaceConnectorKind, FaceMeshStyle> = {
  tessellation: { color: 0xa9bcc2, alpha: 0.3, thickness: 0.7 },
  faceOval: { color: 0xf3f7f5, alpha: 0.92, thickness: 1.7 },
  lips: { color: 0xf3f7f5, alpha: 0.92, thickness: 1.6 },
  leftEye: { color: 0x69f68a, alpha: 1, thickness: 1.8 },
  leftEyebrow: { color: 0x69f68a, alpha: 1, thickness: 1.8 },
  leftIris: { color: 0x69f68a, alpha: 1, thickness: 1.8 },
  rightEye: { color: 0xff6b6b, alpha: 1, thickness: 1.8 },
  rightEyebrow: { color: 0xff6b6b, alpha: 1, thickness: 1.8 },
  rightIris: { color: 0xff6b6b, alpha: 1, thickness: 1.8 },
};

/** Creates one reusable triangle mesh whose quads represent all connector lines in a group. */
export function buildFaceMeshLineTopology(connectorSet: FaceConnectorSet): FaceMeshLineTopology {
  const segmentCount = Math.floor(connectorSet.pairs.length / 2);
  const positions = new Float32Array(segmentCount * 8);
  const uvs = new Float32Array(segmentCount * 8);
  const indices = new Uint32Array(segmentCount * 6);

  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const vertexOffset = segmentIndex * 4;
    const positionOffset = segmentIndex * 8;
    const indexOffset = segmentIndex * 6;

    uvs.set([0, 0, 1, 0, 1, 1, 0, 1], positionOffset);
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
    connectorPairs: connectorSet.pairs,
    indices,
    positions,
    style: connectorStyles[connectorSet.kind],
    uvs,
  };
}

/** Projects normalized face landmarks into a contained, optionally mirrored video viewport. */
export function writeFaceMeshLinePositions({
  landmarks,
  projection,
  target,
  topology,
}: {
  landmarks: Float32Array;
  projection: FaceMeshProjection;
  target: Float32Array;
  topology: FaceMeshLineTopology;
}): void {
  const safeVideoWidth = Math.max(projection.videoWidth, 1);
  const safeVideoHeight = Math.max(projection.videoHeight, 1);
  const scale = Math.min(projection.width / safeVideoWidth, projection.height / safeVideoHeight);
  const renderedWidth = safeVideoWidth * scale;
  const renderedHeight = safeVideoHeight * scale;
  const offsetX = (projection.width - renderedWidth) / 2;
  const offsetY = (projection.height - renderedHeight) / 2;
  const segmentCount = Math.floor(topology.connectorPairs.length / 2);

  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const connectorOffset = segmentIndex * 2;
    const firstIndex = topology.connectorPairs[connectorOffset] ?? 0;
    const secondIndex = topology.connectorPairs[connectorOffset + 1] ?? 0;
    const firstLandmarkOffset = firstIndex * 3;
    const secondLandmarkOffset = secondIndex * 3;
    const firstNormalizedX = landmarks[firstLandmarkOffset] ?? 0;
    const firstNormalizedY = landmarks[firstLandmarkOffset + 1] ?? 0;
    const secondNormalizedX = landmarks[secondLandmarkOffset] ?? 0;
    const secondNormalizedY = landmarks[secondLandmarkOffset + 1] ?? 0;
    const firstX =
      offsetX + (projection.mirrored ? 1 - firstNormalizedX : firstNormalizedX) * renderedWidth;
    const firstY = offsetY + firstNormalizedY * renderedHeight;
    const secondX =
      offsetX + (projection.mirrored ? 1 - secondNormalizedX : secondNormalizedX) * renderedWidth;
    const secondY = offsetY + secondNormalizedY * renderedHeight;
    const deltaX = secondX - firstX;
    const deltaY = secondY - firstY;
    const length = Math.hypot(deltaX, deltaY);
    const halfThickness = topology.style.thickness / 2;
    const normalX = length > 0 ? (-deltaY / length) * halfThickness : 0;
    const normalY = length > 0 ? (deltaX / length) * halfThickness : 0;
    const positionOffset = segmentIndex * 8;

    target.set(
      [
        firstX + normalX,
        firstY + normalY,
        secondX + normalX,
        secondY + normalY,
        secondX - normalX,
        secondY - normalY,
        firstX - normalX,
        firstY - normalY,
      ],
      positionOffset,
    );
  }
}
