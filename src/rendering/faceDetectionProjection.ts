export interface FaceDetectionProjection {
  height: number;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
  width: number;
}

export interface ProjectedFaceRectangle {
  height: number;
  width: number;
  x: number;
  y: number;
}

export interface ProjectedFacePoint {
  x: number;
  y: number;
}

interface ContainedVideoViewport {
  height: number;
  offsetX: number;
  offsetY: number;
  width: number;
}

/** Calculates the same object-fit contain viewport used by the webcam video element. */
export function createContainedVideoViewport(
  projection: FaceDetectionProjection,
): ContainedVideoViewport {
  const safeVideoWidth = Math.max(projection.videoWidth, 1);
  const safeVideoHeight = Math.max(projection.videoHeight, 1);
  const scale = Math.min(projection.width / safeVideoWidth, projection.height / safeVideoHeight);
  const width = safeVideoWidth * scale;
  const height = safeVideoHeight * scale;

  return {
    width,
    height,
    offsetX: (projection.width - width) / 2,
    offsetY: (projection.height - height) / 2,
  };
}

/** Projects one normalized MediaPipe keypoint into Pixi stage coordinates. */
export function projectFacePoint({
  normalizedX,
  normalizedY,
  projection,
}: {
  normalizedX: number;
  normalizedY: number;
  projection: FaceDetectionProjection;
}): ProjectedFacePoint {
  const viewport = createContainedVideoViewport(projection);
  const projectedX = projection.mirrored ? 1 - normalizedX : normalizedX;
  return {
    x: viewport.offsetX + projectedX * viewport.width,
    y: viewport.offsetY + normalizedY * viewport.height,
  };
}

/** Projects a normalized detector box, preserving its left edge after optional mirroring. */
export function projectFaceRectangle({
  normalizedHeight,
  normalizedWidth,
  normalizedX,
  normalizedY,
  projection,
}: {
  normalizedHeight: number;
  normalizedWidth: number;
  normalizedX: number;
  normalizedY: number;
  projection: FaceDetectionProjection;
}): ProjectedFaceRectangle {
  const viewport = createContainedVideoViewport(projection);
  const projectedX = projection.mirrored ? 1 - normalizedX - normalizedWidth : normalizedX;
  return {
    x: viewport.offsetX + projectedX * viewport.width,
    y: viewport.offsetY + normalizedY * viewport.height,
    width: normalizedWidth * viewport.width,
    height: normalizedHeight * viewport.height,
  };
}
