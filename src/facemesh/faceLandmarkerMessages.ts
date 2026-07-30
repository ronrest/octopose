export type FaceLandmarkerDelegate = "CPU" | "GPU";

export type FaceConnectorKind =
  | "tessellation"
  | "faceOval"
  | "lips"
  | "leftEye"
  | "leftEyebrow"
  | "leftIris"
  | "rightEye"
  | "rightEyebrow"
  | "rightIris";

export interface FaceLandmarkerConfiguration {
  delegate: FaceLandmarkerDelegate;
  minFaceDetectionConfidence: number;
  minFacePresenceConfidence: number;
  minTrackingConfidence: number;
}

export interface FaceConnectorSet {
  kind: FaceConnectorKind;
  pairs: Uint16Array;
}

export type FaceLandmarkerWorkerRequest =
  | {
      type: "initialize";
      configuration: FaceLandmarkerConfiguration;
    }
  | {
      type: "infer";
      frame: ImageBitmap;
      timestampMilliseconds: number;
    }
  | {
      type: "dispose";
    };

export type FaceLandmarkerWorkerResponse =
  | {
      type: "ready";
      connectors: FaceConnectorSet[];
    }
  | {
      type: "result";
      landmarks: Float32Array | null;
      latencyMilliseconds: number;
      sequence: number;
    }
  | {
      type: "error";
      message: string;
    };
