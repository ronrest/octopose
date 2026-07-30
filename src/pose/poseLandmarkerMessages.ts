export const POSE_LANDMARK_VALUE_COUNT = 4;

export type PoseLandmarkerDelegate = "CPU" | "GPU";

export interface PoseLandmarkerConfiguration {
  delegate: PoseLandmarkerDelegate;
  minPoseDetectionConfidence: number;
  minPosePresenceConfidence: number;
  minTrackingConfidence: number;
  numPoses: 1;
  outputSegmentationMasks: false;
}

export type PoseLandmarkerWorkerRequest =
  | {
      type: "initialize";
      configuration: PoseLandmarkerConfiguration;
    }
  | {
      type: "infer";
      frame: ImageBitmap;
      timestampMilliseconds: number;
    }
  | {
      type: "dispose";
    };

export type PoseLandmarkerWorkerResponse =
  | {
      type: "ready";
      connections: Uint16Array;
    }
  | {
      type: "result";
      normalizedLandmarks: Float32Array | null;
      worldLandmarks: Float32Array | null;
      latencyMilliseconds: number;
      sequence: number;
    }
  | {
      type: "error";
      message: string;
    };
