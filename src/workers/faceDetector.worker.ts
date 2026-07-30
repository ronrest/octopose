import { type Detection, FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  FACE_DETECTION_FLOATS_PER_FACE,
  FACE_DETECTOR_KEYPOINT_COUNT,
  type FaceDetectorConfiguration,
  type FaceDetectorWorkerRequest,
  type FaceDetectorWorkerResponse,
} from "../simpleface/faceDetectorMessages";

interface FaceDetectorWorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<FaceDetectorWorkerRequest>) => void,
  ): void;
  postMessage(message: FaceDetectorWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as FaceDetectorWorkerScope;
const mediapipeVersion = "0.10.35";
const wasmRoot = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${mediapipeVersion}/wasm`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
let detector: FaceDetector | null = null;
let sequence = 0;

// FaceDetector.detectForVideo() is synchronous. The same worker boundary used by Face Mesh keeps
// model execution away from browser input, React, and Pixi rendering on the main thread.
workerScope.addEventListener("message", (event) => {
  if (event.data.type === "initialize") {
    void initializeDetector(event.data.configuration);
  } else if (event.data.type === "infer") {
    inferFrame(event.data.frame, event.data.timestampMilliseconds);
  } else {
    disposeDetector();
  }
});

/** Loads the pinned MediaPipe WASM runtime and BlazeFace short-range model. */
async function initializeDetector(configuration: FaceDetectorConfiguration): Promise<void> {
  disposeDetector();
  try {
    // Module workers require MediaPipe's ES module WASM loader.
    const fileset = await FilesetResolver.forVisionTasks(wasmRoot, true);
    detector = await FaceDetector.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate: configuration.delegate,
      },
      runningMode: "VIDEO",
      minDetectionConfidence: configuration.minDetectionConfidence,
      minSuppressionThreshold: configuration.minSuppressionThreshold,
    });
    sequence = 0;
    workerScope.postMessage({ type: "ready" });
  } catch (error: unknown) {
    disposeDetector();
    postError(
      error instanceof Error ? error.message : "The face detector could not be initialized.",
    );
  }
}

/** Runs one detector step and transfers a compact, fixed-width array back to the page. */
function inferFrame(frame: ImageBitmap, timestampMilliseconds: number): void {
  const activeDetector = detector;
  if (!activeDetector) {
    frame.close();
    postError("Face detection started before the model was ready.");
    return;
  }

  const startedAt = performance.now();
  try {
    const result = activeDetector.detectForVideo(frame, timestampMilliseconds);
    const detections = flattenDetections({
      detections: result.detections,
      frameHeight: frame.height,
      frameWidth: frame.width,
    });
    sequence += 1;
    const message: FaceDetectorWorkerResponse = {
      type: "result",
      detections,
      latencyMilliseconds: performance.now() - startedAt,
      sequence,
    };
    workerScope.postMessage(message, [detections.buffer]);
  } catch (error: unknown) {
    postError(error instanceof Error ? error.message : "Face detection inference failed.");
  } finally {
    frame.close();
  }
}

/** Normalizes pixel boxes and writes each face into one transferable 18-float record. */
function flattenDetections({
  detections,
  frameHeight,
  frameWidth,
}: {
  detections: Detection[];
  frameHeight: number;
  frameWidth: number;
}): Float32Array {
  const completeDetections = detections.filter(
    (detection) =>
      detection.boundingBox && detection.keypoints.length >= FACE_DETECTOR_KEYPOINT_COUNT,
  );
  const flattened = new Float32Array(completeDetections.length * FACE_DETECTION_FLOATS_PER_FACE);
  const safeFrameWidth = Math.max(frameWidth, 1);
  const safeFrameHeight = Math.max(frameHeight, 1);

  for (let detectionIndex = 0; detectionIndex < completeDetections.length; detectionIndex += 1) {
    const detection = completeDetections[detectionIndex];
    const boundingBox = detection?.boundingBox;
    if (!detection || !boundingBox) {
      continue;
    }
    const offset = detectionIndex * FACE_DETECTION_FLOATS_PER_FACE;
    flattened[offset] = boundingBox.originX / safeFrameWidth;
    flattened[offset + 1] = boundingBox.originY / safeFrameHeight;
    flattened[offset + 2] = boundingBox.width / safeFrameWidth;
    flattened[offset + 3] = boundingBox.height / safeFrameHeight;
    flattened[offset + 4] = boundingBox.angle;
    flattened[offset + 5] = detection.categories[0]?.score ?? 0;

    for (let keypointIndex = 0; keypointIndex < FACE_DETECTOR_KEYPOINT_COUNT; keypointIndex += 1) {
      const keypoint = detection.keypoints[keypointIndex];
      const keypointOffset = offset + 6 + keypointIndex * 2;
      flattened[keypointOffset] = keypoint?.x ?? 0;
      flattened[keypointOffset + 1] = keypoint?.y ?? 0;
    }
  }

  return flattened;
}

/** Closes MediaPipe resources before replacement or worker termination. */
function disposeDetector(): void {
  detector?.close();
  detector = null;
}

/** Normalizes worker failures into a serializable response. */
function postError(message: string): void {
  workerScope.postMessage({ type: "error", message });
}
