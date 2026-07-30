import {
  FilesetResolver,
  type Landmark,
  type NormalizedLandmark,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
import {
  POSE_LANDMARK_VALUE_COUNT,
  type PoseLandmarkerConfiguration,
  type PoseLandmarkerWorkerRequest,
  type PoseLandmarkerWorkerResponse,
} from "../pose/poseLandmarkerMessages";

interface LandmarkerWorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<PoseLandmarkerWorkerRequest>) => void,
  ): void;
  postMessage(message: PoseLandmarkerWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as LandmarkerWorkerScope;
const mediapipeVersion = "0.10.35";
const wasmRoot = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${mediapipeVersion}/wasm`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
let landmarker: PoseLandmarker | null = null;
let sequence = 0;

// DESIGN CHOICE: 0013 run pose inference in a dedicated one-frame worker.
// (See docs/design_choices/0013_run_pose_landmarks_in_worker.md).
// PoseLandmarker's video API is synchronous. A transferable ImageBitmap and strict one-frame
// back-pressure keep inference away from the UI thread without building a stale frame queue.
workerScope.addEventListener("message", (event) => {
  if (event.data.type === "initialize") {
    void initializeLandmarker(event.data.configuration);
  } else if (event.data.type === "infer") {
    inferFrame(event.data.frame, event.data.timestampMilliseconds);
  } else {
    disposeLandmarker();
  }
});

/** Loads the pinned module WASM runtime and Pose Landmarker Lite model. */
async function initializeLandmarker(configuration: PoseLandmarkerConfiguration): Promise<void> {
  disposeLandmarker();
  try {
    // This is a module worker, so MediaPipe must expose its ES-module WASM factory.
    const fileset = await FilesetResolver.forVisionTasks(wasmRoot, true);
    landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate: configuration.delegate,
      },
      runningMode: "VIDEO",
      numPoses: configuration.numPoses,
      minPoseDetectionConfidence: configuration.minPoseDetectionConfidence,
      minPosePresenceConfidence: configuration.minPosePresenceConfidence,
      minTrackingConfidence: configuration.minTrackingConfidence,
      outputSegmentationMasks: configuration.outputSegmentationMasks,
    });
    sequence = 0;
    postReadyMessage();
  } catch (error: unknown) {
    disposeLandmarker();
    postError(error instanceof Error ? error.message : "The pose model could not be initialized.");
  }
}

/** Runs one synchronous pose inference and transfers compact normalized and world coordinates. */
function inferFrame(frame: ImageBitmap, timestampMilliseconds: number): void {
  const activeLandmarker = landmarker;
  if (!activeLandmarker) {
    frame.close();
    postError("Pose tracking started before the model was ready.");
    return;
  }

  const startedAt = performance.now();
  try {
    const result = activeLandmarker.detectForVideo(frame, timestampMilliseconds);
    try {
      const normalizedLandmarks = flattenLandmarks(result.landmarks[0]);
      const worldLandmarks = flattenLandmarks(result.worldLandmarks[0]);
      sequence += 1;
      const message: PoseLandmarkerWorkerResponse = {
        type: "result",
        normalizedLandmarks,
        worldLandmarks,
        latencyMilliseconds: performance.now() - startedAt,
        sequence,
      };
      const transfer: Transferable[] = [];
      if (normalizedLandmarks) {
        transfer.push(normalizedLandmarks.buffer);
      }
      if (worldLandmarks) {
        transfer.push(worldLandmarks.buffer);
      }
      workerScope.postMessage(message, transfer);
    } finally {
      result.close();
    }
  } catch (error: unknown) {
    postError(error instanceof Error ? error.message : "Pose landmark inference failed.");
  } finally {
    frame.close();
  }
}

/** Converts MediaPipe landmark objects into transferable x/y/z/visibility records. */
function flattenLandmarks(
  landmarks: Array<NormalizedLandmark | Landmark> | undefined,
): Float32Array | null {
  if (!landmarks || landmarks.length === 0) {
    return null;
  }

  const flattened = new Float32Array(landmarks.length * POSE_LANDMARK_VALUE_COUNT);
  for (let index = 0; index < landmarks.length; index += 1) {
    const landmark = landmarks[index];
    if (!landmark) {
      continue;
    }
    const targetOffset = index * POSE_LANDMARK_VALUE_COUNT;
    flattened[targetOffset] = landmark.x;
    flattened[targetOffset + 1] = landmark.y;
    flattened[targetOffset + 2] = landmark.z;
    flattened[targetOffset + 3] = landmark.visibility;
  }
  return flattened;
}

/** Sends MediaPipe's canonical skeleton connections once per initialization. */
function postReadyMessage(): void {
  const connections = Uint16Array.from(
    PoseLandmarker.POSE_CONNECTIONS.flatMap(({ start, end }) => [start, end]),
  );
  workerScope.postMessage({ type: "ready", connections }, [connections.buffer]);
}

/** Closes MediaPipe resources before replacement or worker termination. */
function disposeLandmarker(): void {
  landmarker?.close();
  landmarker = null;
}

/** Normalizes worker failures into a small serializable response. */
function postError(message: string): void {
  workerScope.postMessage({ type: "error", message });
}
