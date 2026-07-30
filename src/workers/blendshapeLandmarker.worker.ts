import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { normalizeBlendshapeCategories } from "../blendshapes/blendshapeCatalog";
import type {
  BlendshapeLandmarkerConfiguration,
  BlendshapeLandmarkerWorkerRequest,
  BlendshapeLandmarkerWorkerResponse,
} from "../blendshapes/blendshapeLandmarkerMessages";
import type { FaceConnectorKind, FaceConnectorSet } from "../facemesh/faceLandmarkerMessages";

interface LandmarkerWorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<BlendshapeLandmarkerWorkerRequest>) => void,
  ): void;
  postMessage(message: BlendshapeLandmarkerWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as LandmarkerWorkerScope;
const mediapipeVersion = "0.10.35";
const wasmRoot = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${mediapipeVersion}/wasm`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
let landmarker: FaceLandmarker | null = null;
let sequence = 0;

// DESIGN CHOICE: 0011 run synchronous face inference in a dedicated worker.
// (See docs/design_choices/0011_run_face_landmarks_in_worker.md).
// Blendshape scores and preview landmarks come from the same single-person model call, so they stay
// frame-aligned while the UI thread only owns camera capture and demand-rendered presentation.
workerScope.addEventListener("message", (event) => {
  if (event.data.type === "initialize") {
    void initializeLandmarker(event.data.configuration);
  } else if (event.data.type === "infer") {
    inferFrame(event.data.frame, event.data.timestampMilliseconds);
  } else {
    disposeLandmarker();
  }
});

/** Loads the pinned model with blendshape output enabled for exactly one detected person. */
async function initializeLandmarker(
  configuration: BlendshapeLandmarkerConfiguration,
): Promise<void> {
  disposeLandmarker();
  try {
    // Module workers require MediaPipe's ES-module WASM loader rather than its classic script.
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
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
    });
    sequence = 0;
    postReadyMessage();
  } catch (error: unknown) {
    disposeLandmarker();
    postError(
      error instanceof Error ? error.message : "The blendshape model could not initialize.",
    );
  }
}

/** Runs one synchronous inference and transfers one face's mesh plus its 52 ordered coefficients. */
function inferFrame(frame: ImageBitmap, timestampMilliseconds: number): void {
  const activeLandmarker = landmarker;
  if (!activeLandmarker) {
    frame.close();
    postError("Motion capture started before the blendshape model was ready.");
    return;
  }

  const startedAt = performance.now();
  try {
    const result = activeLandmarker.detectForVideo(frame, timestampMilliseconds);
    const landmarks = flattenLandmarks(result.faceLandmarks[0]);
    const categories = result.faceBlendshapes[0]?.categories;
    const blendshapes =
      categories && categories.length > 0 ? normalizeBlendshapeCategories(categories) : null;
    sequence += 1;
    const message: BlendshapeLandmarkerWorkerResponse = {
      type: "result",
      blendshapes,
      landmarks,
      latencyMilliseconds: performance.now() - startedAt,
      sequence,
    };
    const transfers: Transferable[] = [];
    if (landmarks) {
      transfers.push(landmarks.buffer);
    }
    if (blendshapes) {
      transfers.push(blendshapes.buffer);
    }
    workerScope.postMessage(message, transfers);
  } catch (error: unknown) {
    postError(error instanceof Error ? error.message : "Blendshape inference failed.");
  } finally {
    frame.close();
  }
}

/** Converts the first detected face into one transferable x/y/z landmark array. */
function flattenLandmarks(landmarks: NormalizedLandmark[] | undefined): Float32Array | null {
  if (!landmarks || landmarks.length === 0) {
    return null;
  }
  const flattened = new Float32Array(landmarks.length * 3);
  for (const [index, landmark] of landmarks.entries()) {
    const targetOffset = index * 3;
    flattened[targetOffset] = landmark.x;
    flattened[targetOffset + 1] = landmark.y;
    flattened[targetOffset + 2] = landmark.z;
  }
  return flattened;
}

/** Transfers MediaPipe's static preview connector graph once after initialization. */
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

/** Normalizes worker failures into a serializable response. */
function postError(message: string): void {
  workerScope.postMessage({ type: "error", message });
}
