import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import type {
  FaceConnectorKind,
  FaceConnectorSet,
  FaceLandmarkerConfiguration,
  FaceLandmarkerWorkerRequest,
  FaceLandmarkerWorkerResponse,
} from "../facemesh/faceLandmarkerMessages";

interface LandmarkerWorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<FaceLandmarkerWorkerRequest>) => void,
  ): void;
  postMessage(message: FaceLandmarkerWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as LandmarkerWorkerScope;
const mediapipeVersion = "0.10.35";
const wasmRoot = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${mediapipeVersion}/wasm`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
let landmarker: FaceLandmarker | null = null;
let sequence = 0;

// DESIGN CHOICE: 0011 run face inference in a dedicated worker.
// (See docs/design_choices/0011_run_face_landmarks_in_worker.md).
// MediaPipe's web video call is synchronous, so transferring resized ImageBitmaps keeps that work
// away from React and the browser's UI thread while bounding the queue to one frame.
workerScope.addEventListener("message", (event) => {
  if (event.data.type === "initialize") {
    void initializeLandmarker(event.data.configuration);
  } else if (event.data.type === "infer") {
    inferFrame(event.data.frame, event.data.timestampMilliseconds);
  } else {
    disposeLandmarker();
  }
});

/** Loads the pinned WASM runtime and model with user-selected performance options. */
async function initializeLandmarker(configuration: FaceLandmarkerConfiguration): Promise<void> {
  disposeLandmarker();
  try {
    // This file is loaded as a module worker, so MediaPipe must use its ES module WASM loader.
    // Its classic loader does not publish ModuleFactory inside Vite's module-worker runtime.
    const fileset = await FilesetResolver.forVisionTasks(wasmRoot, true);
    landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate: configuration.delegate,
      },
      runningMode: "VIDEO",
      numFaces: 1,
      minFaceDetectionConfidence: configuration.minFaceDetectionConfidence,
      minFacePresenceConfidence: configuration.minFacePresenceConfidence,
      minTrackingConfidence: configuration.minTrackingConfidence,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
    sequence = 0;
    postReadyMessage();
  } catch (error: unknown) {
    disposeLandmarker();
    postError(error instanceof Error ? error.message : "The face model could not be initialized.");
  }
}

/** Runs one synchronous MediaPipe step inside this worker, then transfers compact coordinates. */
function inferFrame(frame: ImageBitmap, timestampMilliseconds: number): void {
  const activeLandmarker = landmarker;
  if (!activeLandmarker) {
    frame.close();
    postError("Motion capture started before the face model was ready.");
    return;
  }

  const startedAt = performance.now();
  try {
    const result = activeLandmarker.detectForVideo(frame, timestampMilliseconds);
    const landmarks = flattenLandmarks(result.faceLandmarks[0]);
    sequence += 1;
    const message: FaceLandmarkerWorkerResponse = {
      type: "result",
      landmarks,
      latencyMilliseconds: performance.now() - startedAt,
      sequence,
    };
    workerScope.postMessage(message, landmarks ? [landmarks.buffer] : []);
  } catch (error: unknown) {
    postError(error instanceof Error ? error.message : "Face landmark inference failed.");
  } finally {
    frame.close();
  }
}

/** Converts MediaPipe objects into one transferable x/y/z array. */
function flattenLandmarks(landmarks: NormalizedLandmark[] | undefined): Float32Array | null {
  if (!landmarks || landmarks.length === 0) {
    return null;
  }
  const flattened = new Float32Array(landmarks.length * 3);
  for (let index = 0; index < landmarks.length; index += 1) {
    const landmark = landmarks[index];
    if (!landmark) {
      continue;
    }
    const targetOffset = index * 3;
    flattened[targetOffset] = landmark.x;
    flattened[targetOffset + 1] = landmark.y;
    flattened[targetOffset + 2] = landmark.z;
  }
  return flattened;
}

/** Serializes MediaPipe's static connector definitions once per worker initialization. */
function postReadyMessage(): void {
  const connectorSources: Array<{
    kind: FaceConnectorKind;
    connections: Array<{ start: number; end: number }>;
  }> = [
    { kind: "tessellation", connections: FaceLandmarker.FACE_LANDMARKS_TESSELATION },
    { kind: "faceOval", connections: FaceLandmarker.FACE_LANDMARKS_FACE_OVAL },
    { kind: "lips", connections: FaceLandmarker.FACE_LANDMARKS_LIPS },
    { kind: "leftEye", connections: FaceLandmarker.FACE_LANDMARKS_LEFT_EYE },
    { kind: "leftEyebrow", connections: FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW },
    { kind: "leftIris", connections: FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS },
    { kind: "rightEye", connections: FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE },
    { kind: "rightEyebrow", connections: FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW },
    { kind: "rightIris", connections: FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS },
  ];
  const connectors: FaceConnectorSet[] = connectorSources.map(({ kind, connections }) => ({
    kind,
    pairs: Uint16Array.from(connections.flatMap(({ start, end }) => [start, end])),
  }));
  workerScope.postMessage(
    { type: "ready", connectors },
    connectors.map(({ pairs }) => pairs.buffer),
  );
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
