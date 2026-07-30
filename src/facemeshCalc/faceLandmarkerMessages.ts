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

export type FacemeshCalcWorkerRequest =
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

export type FacemeshCalcWorkerResponse =
  | {
      type: "ready";
      connectors: FaceConnectorSet[];
    }
  | {
      type: "result";
      landmarkPackingMilliseconds: number;
      landmarks: Float32Array | null;
      latencyMilliseconds: number;
      modelMilliseconds: number;
      sequence: number;
    }
  | {
      type: "error";
      message: string;
    };
