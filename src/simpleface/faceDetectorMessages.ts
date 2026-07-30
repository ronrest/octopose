export const FACE_DETECTOR_KEYPOINT_COUNT = 6;

export const FACE_DETECTOR_KEYPOINT_NAMES = [
  "leftEye",
  "rightEye",
  "noseTip",
  "mouth",
  "leftTragion",
  "rightTragion",
] as const;

export type FaceDetectorKeypointName = (typeof FACE_DETECTOR_KEYPOINT_NAMES)[number];

// Four normalized box values, the source angle, confidence, then x/y for six keypoints.
export const FACE_DETECTION_FLOATS_PER_FACE = 18;

export type FaceDetectorDelegate = "CPU" | "GPU";

export interface FaceDetectorConfiguration {
  delegate: FaceDetectorDelegate;
  minDetectionConfidence: number;
  minSuppressionThreshold: number;
}

export type FaceDetectorWorkerRequest =
  | {
      type: "initialize";
      configuration: FaceDetectorConfiguration;
    }
  | {
      type: "infer";
      frame: ImageBitmap;
      timestampMilliseconds: number;
    }
  | {
      type: "dispose";
    };

export type FaceDetectorWorkerResponse =
  | {
      type: "ready";
    }
  | {
      type: "result";
      detections: Float32Array;
      latencyMilliseconds: number;
      sequence: number;
    }
  | {
      type: "error";
      message: string;
    };
