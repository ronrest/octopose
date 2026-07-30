import { useCallback, useEffect, useRef, useState } from "react";
import { PixiFaceDetectorRenderer } from "../../rendering/PixiFaceDetectorRenderer";
import {
  FACE_DETECTION_FLOATS_PER_FACE,
  type FaceDetectorWorkerRequest,
  type FaceDetectorWorkerResponse,
} from "../../simpleface/faceDetectorMessages";
import {
  calculateHeadPoseSignals,
  calculateRelativeHeadPose,
  calculateViewerHeadCenter,
  type HeadPoseMetrics,
  type HeadPoseSignals,
  smoothHeadPoseMetrics,
} from "../../simpleface/headPoseMetrics";

export interface FrameResolution {
  height: number;
  label: string;
  value: string;
  width: number;
}

export interface SimplefaceSettings {
  captureResolution: FrameResolution;
  delegate: "CPU" | "GPU";
  deviceId: string;
  inferenceFramesPerSecond: number;
  minDetectionConfidence: number;
  minSuppressionThreshold: number;
  mirrored: boolean;
}

export const simplefaceCaptureResolutionOptions: FrameResolution[] = [
  { value: "320x240", label: "320 × 240 · lowest CPU", width: 320, height: 240 },
  { value: "640x480", label: "640 × 480 · balanced", width: 640, height: 480 },
  { value: "1280x720", label: "1280 × 720 · detailed", width: 1280, height: 720 },
];

export const defaultSimplefaceSettings: SimplefaceSettings = {
  captureResolution: simplefaceCaptureResolutionOptions[1] ?? {
    value: "640x480",
    label: "640 × 480 · balanced",
    width: 640,
    height: 480,
  },
  delegate: "CPU",
  deviceId: "",
  inferenceFramesPerSecond: 24,
  minDetectionConfidence: 0.5,
  minSuppressionThreshold: 0.3,
  mirrored: true,
};

type CameraPhase = "off" | "starting" | "on";
type DetectionPhase = "off" | "loading" | "ready";

interface LatencySample {
  recordedAt: number;
  value: number;
}

/** Coordinates camera capture, worker detection, and demand-rendered Pixi updates. */
export function useSimplefaceSession(settings: SimplefaceSettings) {
  const detectionHostRef = useRef<HTMLDivElement>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const latencyOutputRef = useRef<HTMLOutputElement>(null);
  const headCenterOutputRef = useRef<HTMLOutputElement>(null);
  const headRollOutputRef = useRef<HTMLOutputElement>(null);
  const headYawOutputRef = useRef<HTMLOutputElement>(null);
  const headPitchOutputRef = useRef<HTMLOutputElement>(null);
  const rendererRef = useRef<PixiFaceDetectorRenderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const detectionActiveRef = useRef(false);
  const frameInFlightRef = useRef(false);
  const lastCapturedVideoTimeRef = useRef(-1);
  const lastSentAtRef = useRef(-1);
  const lastTimestampRef = useRef(-1);
  const latencySamplesRef = useRef<LatencySample[]>([]);
  const settingsRef = useRef(settings);
  const faceCountRef = useRef(0);
  const headPoseAvailableRef = useRef(false);
  const latestHeadPoseSignalsRef = useRef<HeadPoseSignals | null>(null);
  const neutralHeadPoseRef = useRef<HeadPoseSignals | null>(null);
  const smoothedHeadPoseRef = useRef<HeadPoseMetrics | null>(null);
  const [cameraPhase, setCameraPhase] = useState<CameraPhase>("off");
  const [detectionPhase, setDetectionPhase] = useState<DetectionPhase>("off");
  const [rendererReady, setRendererReady] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [actualCaptureSize, setActualCaptureSize] = useState("Not started");
  const [faceCount, setFaceCount] = useState(0);
  const [hasHeadPose, setHasHeadPose] = useState(false);
  const [hasNeutralBaseline, setHasNeutralBaseline] = useState(false);
  const [status, setStatus] = useState("Ready. Camera access begins only when requested.");
  const [error, setError] = useState<string | null>(null);
  settingsRef.current = settings;

  /** Updates React diagnostics only when the number of visible faces changes. */
  const updateFaceCount = useCallback((nextFaceCount: number): void => {
    if (faceCountRef.current === nextFaceCount) {
      return;
    }
    faceCountRef.current = nextFaceCount;
    setFaceCount(nextFaceCount);
  }, []);

  /** Updates baseline-button availability only when a usable primary pose appears or disappears. */
  const updateHeadPoseAvailability = useCallback((available: boolean): void => {
    if (headPoseAvailableRef.current === available) {
      return;
    }
    headPoseAvailableRef.current = available;
    setHasHeadPose(available);
  }, []);

  /** Writes live metrics directly to output elements without triggering per-frame React renders. */
  const writeHeadPoseOutputs = useCallback(
    (signals: HeadPoseSignals | null, metrics: HeadPoseMetrics | null): void => {
      if (!signals) {
        setOutputValue(headCenterOutputRef.current, "—");
        setOutputValue(headRollOutputRef.current, "—");
        setOutputValue(headYawOutputRef.current, "—");
        setOutputValue(headPitchOutputRef.current, "—");
        return;
      }

      const headCenter = calculateViewerHeadCenter({
        mirrored: settingsRef.current.mirrored,
        signals,
      });
      setOutputValue(
        headCenterOutputRef.current,
        `X ${formatProportional(headCenter.x)}, Y ${formatProportional(headCenter.y)}`,
      );
      setOutputValue(
        headRollOutputRef.current,
        metrics ? formatSigned(metrics.rollDegrees, "°") : "Set neutral",
      );
      setOutputValue(
        headYawOutputRef.current,
        metrics ? formatSigned(metrics.yawDegrees, "°") : "Set neutral",
      );
      setOutputValue(
        headPitchOutputRef.current,
        metrics ? formatSigned(metrics.pitchDegrees, "°") : "Set neutral",
      );
      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.headCenterX = headCenter.x.toFixed(3);
        previewHost.dataset.headCenterY = headCenter.y.toFixed(3);
      }
    },
    [],
  );

  /** Clears only the current pose sample while retaining a user-set neutral baseline. */
  const clearCurrentHeadPose = useCallback((): void => {
    latestHeadPoseSignalsRef.current = null;
    smoothedHeadPoseRef.current = null;
    updateHeadPoseAvailability(false);
    writeHeadPoseOutputs(null, null);
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.headPose = "unavailable";
      delete previewHost.dataset.headRoll;
      delete previewHost.dataset.headYaw;
      delete previewHost.dataset.headPitch;
      delete previewHost.dataset.headCenterX;
      delete previewHost.dataset.headCenterY;
    }
  }, [updateHeadPoseAvailability, writeHeadPoseOutputs]);

  /** Calculates, calibrates, smooths, and presents the largest face's current head pose. */
  const updateHeadPose = useCallback(
    ({
      detections,
      videoHeight,
      videoWidth,
    }: {
      detections: Float32Array;
      videoHeight: number;
      videoWidth: number;
    }): HeadPoseMetrics | null => {
      const signals = calculateHeadPoseSignals({ detections, videoHeight, videoWidth });
      latestHeadPoseSignalsRef.current = signals;
      updateHeadPoseAvailability(Boolean(signals));
      const baseline = neutralHeadPoseRef.current;
      const rawMetrics =
        signals && baseline ? calculateRelativeHeadPose({ baseline, current: signals }) : null;
      const metrics = rawMetrics
        ? smoothHeadPoseMetrics({
            current: rawMetrics,
            previous: smoothedHeadPoseRef.current,
          })
        : null;
      smoothedHeadPoseRef.current = metrics;
      writeHeadPoseOutputs(signals, metrics);

      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.headPose = signals ? "ready" : "unavailable";
        if (metrics) {
          previewHost.dataset.headRoll = metrics.rollDegrees.toFixed(2);
          previewHost.dataset.headYaw = metrics.yawDegrees.toFixed(2);
          previewHost.dataset.headPitch = metrics.pitchDegrees.toFixed(2);
        } else {
          delete previewHost.dataset.headRoll;
          delete previewHost.dataset.headYaw;
          delete previewHost.dataset.headPitch;
        }
      }
      return metrics;
    },
    [updateHeadPoseAvailability, writeHeadPoseOutputs],
  );

  /** Captures the current largest face as the zero point for translation and rotation. */
  const setNeutralBaseline = useCallback((): void => {
    const signals = latestHeadPoseSignalsRef.current;
    if (!signals) {
      return;
    }
    neutralHeadPoseRef.current = { ...signals };
    smoothedHeadPoseRef.current = null;
    const metrics = calculateRelativeHeadPose({ baseline: signals, current: signals });
    smoothedHeadPoseRef.current = metrics;
    setHasNeutralBaseline(true);
    writeHeadPoseOutputs(signals, metrics);
    rendererRef.current?.setHeadPose(metrics);
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.neutralBaseline = "set";
      previewHost.dataset.headRoll = "0.00";
      previewHost.dataset.headYaw = "0.00";
      previewHost.dataset.headPitch = "0.00";
    }
    setStatus("Neutral head position set. Pose values are now relative to this frame.");
  }, [writeHeadPoseOutputs]);

  /** Discards calibration when the camera source itself stops. */
  const clearNeutralBaseline = useCallback((): void => {
    neutralHeadPoseRef.current = null;
    smoothedHeadPoseRef.current = null;
    setHasNeutralBaseline(false);
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.neutralBaseline = "unset";
    }
  }, []);

  /** Records a rolling one-second average directly into an output element. */
  const updateLatency = useCallback((latencyMilliseconds: number): void => {
    const now = performance.now();
    const samples = latencySamplesRef.current;
    samples.push({ recordedAt: now, value: latencyMilliseconds });
    while (samples[0] && now - samples[0].recordedAt > 1_000) {
      samples.shift();
    }
    const average = samples.reduce((total, sample) => total + sample.value, 0) / samples.length;
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = `Face ${average.toFixed(1)} ms`;
      latencyOutputRef.current.textContent = `Face ${average.toFixed(1)} ms`;
    }
  }, []);

  /** Captures at most one native-size BlazeFace bitmap while the worker owns the previous one. */
  const captureFrame = useCallback(function captureFrame(animationTime: number): void {
    if (!detectionActiveRef.current) {
      return;
    }
    animationFrameRef.current = requestAnimationFrame(captureFrame);

    const video = videoRef.current;
    const worker = workerRef.current;
    const minimumInterval = 1_000 / settingsRef.current.inferenceFramesPerSecond;
    if (
      !video ||
      !worker ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0 ||
      frameInFlightRef.current ||
      animationTime - lastSentAtRef.current < minimumInterval ||
      video.currentTime === lastCapturedVideoTimeRef.current
    ) {
      return;
    }

    frameInFlightRef.current = true;
    lastSentAtRef.current = animationTime;
    lastCapturedVideoTimeRef.current = video.currentTime;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    void createImageBitmap(video, 0, 0, sourceWidth, sourceHeight, {
      resizeWidth: 128,
      resizeHeight: 128,
      resizeQuality: "low",
    })
      .then((frame) => {
        const activeWorker = workerRef.current;
        if (!detectionActiveRef.current || !activeWorker || activeWorker !== worker) {
          frame.close();
          frameInFlightRef.current = false;
          return;
        }
        const timestampMilliseconds = Math.max(performance.now(), lastTimestampRef.current + 0.01);
        lastTimestampRef.current = timestampMilliseconds;
        const request: FaceDetectorWorkerRequest = {
          type: "infer",
          frame,
          timestampMilliseconds,
        };
        activeWorker.postMessage(request, [frame]);
      })
      .catch((captureError: unknown) => {
        frameInFlightRef.current = false;
        setError(
          captureError instanceof Error
            ? captureError.message
            : "The current camera frame could not be prepared.",
        );
      });
  }, []);

  /** Stops and discards the detector worker without touching the webcam stream. */
  const stopFaceDetection = useCallback((): void => {
    detectionActiveRef.current = false;
    frameInFlightRef.current = false;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    const worker = workerRef.current;
    if (worker) {
      const request: FaceDetectorWorkerRequest = { type: "dispose" };
      worker.postMessage(request);
      worker.terminate();
      workerRef.current = null;
    }
    rendererRef.current?.clear();
    clearCurrentHeadPose();
    latencySamplesRef.current = [];
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = "Face — ms";
      latencyOutputRef.current.textContent = "Face — ms";
    }
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.faceCount = "0";
      delete previewHost.dataset.detectionSequence;
    }
    updateFaceCount(0);
    setDetectionPhase("off");
    setStatus(streamRef.current ? "Webcam preview is running." : "Camera and detection are off.");
  }, [clearCurrentHeadPose, updateFaceCount]);

  /** Requests a constrained webcam stream and reports the actual browser-selected resolution. */
  const startWebcam = useCallback(async (): Promise<void> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not expose webcam capture through mediaDevices.");
      return;
    }

    const video = videoRef.current;
    if (!video) {
      return;
    }
    setCameraPhase("starting");
    setError(null);
    setStatus("Requesting webcam permission…");
    let stream: MediaStream | null = null;
    try {
      const currentSettings = settingsRef.current;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          deviceId: currentSettings.deviceId ? { exact: currentSettings.deviceId } : undefined,
          width: { ideal: currentSettings.captureResolution.width },
          height: { ideal: currentSettings.captureResolution.height },
          frameRate: { ideal: 30, max: 30 },
        },
      });
      const previousStream = streamRef.current;
      streamRef.current = stream;
      video.srcObject = stream;
      await waitForVideoMetadata(video);
      await video.play();
      previousStream?.getTracks().forEach((track) => {
        track.stop();
      });

      const trackSettings = stream.getVideoTracks()[0]?.getSettings();
      const width = trackSettings?.width ?? video.videoWidth;
      const height = trackSettings?.height ?? video.videoHeight;
      setActualCaptureSize(width && height ? `${width} × ${height}` : "Browser default");
      setCameraPhase("on");
      setStatus("Webcam preview is running. Start face detection when ready.");

      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraDevices(devices.filter((device) => device.kind === "videoinput"));
    } catch (cameraError: unknown) {
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
      streamRef.current = null;
      video.srcObject = null;
      setCameraPhase("off");
      setActualCaptureSize("Not started");
      setError(describeCameraError(cameraError));
      setStatus("Webcam did not start.");
    }
  }, []);

  /** Stops both face detection and every media track owned by this page. */
  const stopWebcam = useCallback((): void => {
    stopFaceDetection();
    clearNeutralBaseline();
    streamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setCameraPhase("off");
    setActualCaptureSize("Not started");
    setStatus("Camera and detection are off.");
  }, [clearNeutralBaseline, stopFaceDetection]);

  /** Creates and initializes a fresh detector worker with the current thresholds. */
  const startFaceDetection = useCallback((): void => {
    if (cameraPhase !== "on" || !rendererReady || workerRef.current) {
      return;
    }
    setError(null);
    setDetectionPhase("loading");
    setStatus("Loading the BlazeFace short-range model in a worker…");
    updateFaceCount(0);
    const worker = new Worker(new URL("../../workers/faceDetector.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<FaceDetectorWorkerResponse>): void => {
      if (workerRef.current !== worker) {
        return;
      }
      const response = event.data;
      if (response.type === "ready") {
        detectionActiveRef.current = true;
        frameInFlightRef.current = false;
        lastCapturedVideoTimeRef.current = -1;
        lastSentAtRef.current = -1;
        lastTimestampRef.current = -1;
        setDetectionPhase("ready");
        setStatus("Face detection is active in a background worker.");
        animationFrameRef.current = requestAnimationFrame(captureFrame);
        return;
      }
      if (response.type === "error") {
        setError(response.message);
        stopFaceDetection();
        return;
      }

      frameInFlightRef.current = false;
      updateLatency(response.latencyMilliseconds);
      const nextFaceCount = Math.floor(response.detections.length / FACE_DETECTION_FLOATS_PER_FACE);
      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.faceCount = String(nextFaceCount);
        previewHost.dataset.detectionSequence = String(response.sequence);
      }
      updateFaceCount(nextFaceCount);
      if (nextFaceCount === 0) {
        clearCurrentHeadPose();
        rendererRef.current?.clear();
        return;
      }
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const headPose = updateHeadPose({
        detections: response.detections,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
      });
      rendererRef.current?.update({
        detections: response.detections,
        headPose,
        mirrored: settingsRef.current.mirrored,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
      });
    };

    worker.onerror = (workerError): void => {
      setError(workerError.message || "The face detector worker stopped unexpectedly.");
      stopFaceDetection();
    };

    const currentSettings = settingsRef.current;
    const request: FaceDetectorWorkerRequest = {
      type: "initialize",
      configuration: {
        delegate: currentSettings.delegate,
        minDetectionConfidence: currentSettings.minDetectionConfidence,
        minSuppressionThreshold: currentSettings.minSuppressionThreshold,
      },
    };
    worker.postMessage(request);
  }, [
    cameraPhase,
    captureFrame,
    clearCurrentHeadPose,
    rendererReady,
    stopFaceDetection,
    updateFaceCount,
    updateHeadPose,
    updateLatency,
  ]);

  useEffect(() => {
    const host = detectionHostRef.current;
    if (!host) {
      return;
    }
    const renderer = new PixiFaceDetectorRenderer();
    rendererRef.current = renderer;
    let cancelled = false;
    void renderer
      .mount(host)
      .then(() => {
        if (!cancelled) {
          setRendererReady(true);
        }
      })
      .catch((rendererError: unknown) => {
        setError(
          rendererError instanceof Error
            ? rendererError.message
            : "The face detector renderer could not start.",
        );
      });

    return () => {
      cancelled = true;
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setMirrored(settings.mirrored);
    writeHeadPoseOutputs(latestHeadPoseSignalsRef.current, smoothedHeadPoseRef.current);
  }, [settings.mirrored, writeHeadPoseOutputs]);

  useEffect(() => {
    return () => {
      detectionActiveRef.current = false;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      workerRef.current?.terminate();
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, []);

  return {
    actualCaptureSize,
    cameraDevices,
    cameraPhase,
    detectionHostRef,
    detectionPhase,
    error,
    faceCount,
    hasHeadPose,
    hasNeutralBaseline,
    headCenterOutputRef,
    headPitchOutputRef,
    headRollOutputRef,
    headYawOutputRef,
    latencyOutputRef,
    previewHostRef,
    rendererReady,
    setNeutralBaseline,
    startFaceDetection,
    startWebcam,
    status,
    stopFaceDetection,
    stopWebcam,
    videoRef,
  };
}

/** Waits for real video dimensions, with a bounded error instead of a hanging status. */
async function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA && video.videoWidth > 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("The webcam opened but did not provide video metadata."));
    }, 10_000);
    const handleLoadedMetadata = (): void => {
      cleanup();
      resolve();
    };
    const handleError = (): void => {
      cleanup();
      reject(new Error("The webcam video element could not read the selected stream."));
    };
    const cleanup = (): void => {
      window.clearTimeout(timeout);
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("error", handleError);
    };
    video.addEventListener("loadedmetadata", handleLoadedMetadata, { once: true });
    video.addEventListener("error", handleError, { once: true });
  });
}

/** Gives common permission/device failures a useful message while retaining unknown details. */
function describeCameraError(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Webcam permission was denied. Allow camera access for this site, then try again.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No webcam matched the selected capture settings.";
  }
  return error instanceof Error ? error.message : "The webcam could not be started.";
}

/** Keeps output.value and visible text synchronized for browser and assistive-technology support. */
function setOutputValue(output: HTMLOutputElement | null, value: string): void {
  if (!output) {
    return;
  }
  output.value = value;
  output.textContent = value;
}

/** Formats a signed value while avoiding a distracting negative zero near the neutral pose. */
function formatSigned(value: number, suffix: string): string {
  const displayValue = Math.abs(value) < 0.05 ? 0 : value;
  return `${displayValue >= 0 ? "+" : ""}${displayValue.toFixed(1)}${suffix}`;
}

/** Formats a bounded proportional coordinate without displaying negative zero at frame center. */
function formatProportional(value: number): string {
  return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
}
