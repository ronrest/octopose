import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import type {
  FaceConnectorKind,
  FaceConnectorSet,
  FaceLandmarkerConfiguration,
  FacemeshCalcWorkerRequest,
  FacemeshCalcWorkerResponse,
} from "../facemeshCalc/faceLandmarkerMessages";

interface LandmarkerWorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<FacemeshCalcWorkerRequest>) => void,
  ): void;
  postMessage(message: FacemeshCalcWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as LandmarkerWorkerScope;
const mediapipeVersion = "0.10.35";
const wasmRoot = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${mediapipeVersion}/wasm`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
let landmarker: FaceLandmarker | null = null;
let sequence = 0;

// This endpoint owns a separate worker so its lifecycle and future processing cannot change the
// original Face Mesh page. Synchronous MediaPipe video inference remains off the browser UI thread.
workerScope.addEventListener("message", (event) => {
  if (event.data.type === "initialize") {
    void initializeLandmarker(event.data.configuration);
  } else if (event.data.type === "infer") {
    inferFrame(event.data.frame, event.data.timestampMilliseconds);
  } else {
    disposeLandmarker();
  }
});

/** Loads the pinned WASM runtime and landmark-only model for one face. */
async function initializeLandmarker(configuration: FaceLandmarkerConfiguration): Promise<void> {
  disposeLandmarker();
  try {
    // A module worker requires MediaPipe's ES module WASM loader.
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

/** Runs one synchronous inference step and transfers only the first face's compact coordinates. */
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
    const modelCompletedAt = performance.now();
    const landmarks = flattenLandmarks(result.faceLandmarks[0]);
    const packingCompletedAt = performance.now();
    sequence += 1;
    const message: FacemeshCalcWorkerResponse = {
      type: "result",
      landmarkPackingMilliseconds: packingCompletedAt - modelCompletedAt,
      landmarks,
      latencyMilliseconds: packingCompletedAt - startedAt,
      modelMilliseconds: modelCompletedAt - startedAt,
      sequence,
    };
    workerScope.postMessage(message, landmarks ? [landmarks.buffer] : []);
  } catch (error: unknown) {
    postError(error instanceof Error ? error.message : "Face landmark inference failed.");
  } finally {
    frame.close();
  }
}

/** Converts MediaPipe landmark objects into one transferable x/y/z array. */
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

/** Sends MediaPipe's static line topology once for the independent Pixi preview. */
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

/** Closes model resources before replacement or worker termination. */
function disposeLandmarker(): void {
  landmarker?.close();
  landmarker = null;
}

/** Normalizes worker failures into a small serializable response. */
function postError(message: string): void {
  workerScope.postMessage({ type: "error", message });
}
