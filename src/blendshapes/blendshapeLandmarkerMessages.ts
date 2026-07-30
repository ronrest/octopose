import type { FaceConnectorSet } from "../facemesh/faceLandmarkerMessages";

export type BlendshapeLandmarkerDelegate = "CPU" | "GPU";

export interface BlendshapeLandmarkerConfiguration {
  delegate: BlendshapeLandmarkerDelegate;
  minFaceDetectionConfidence: number;
  minFacePresenceConfidence: number;
  minTrackingConfidence: number;
}

export type BlendshapeLandmarkerWorkerRequest =
  | {
      type: "initialize";
      configuration: BlendshapeLandmarkerConfiguration;
    }
  | {
      type: "infer";
      frame: ImageBitmap;
      timestampMilliseconds: number;
    }
  | {
      type: "dispose";
    };

export type BlendshapeLandmarkerWorkerResponse =
  | {
      type: "ready";
      connectors: FaceConnectorSet[];
    }
  | {
      type: "result";
      blendshapes: Float32Array | null;
      landmarks: Float32Array | null;
      latencyMilliseconds: number;
      sequence: number;
    }
  | {
      type: "error";
      message: string;
    };
