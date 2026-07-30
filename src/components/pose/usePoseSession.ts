import { useCallback, useEffect, useRef, useState } from "react";
import { calculatePoseHeadPoseSignals } from "../../pose/poseHeadPoseMetrics";
import type {
  PoseLandmarkerWorkerRequest,
  PoseLandmarkerWorkerResponse,
} from "../../pose/poseLandmarkerMessages";
import { POSE_LANDMARK_VALUE_COUNT } from "../../pose/poseLandmarkerMessages";
import { PixiPoseRenderer } from "../../rendering/PixiPoseRenderer";
import {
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

export interface PoseSettings {
  captureResolution: FrameResolution;
  delegate: "CPU" | "GPU";
  deviceId: string;
  inferenceFramesPerSecond: number;
  inferenceResolution: FrameResolution;
  minPoseDetectionConfidence: number;
  minPosePresenceConfidence: number;
  minTrackingConfidence: number;
  mirrored: boolean;
}

export const poseCaptureResolutionOptions: FrameResolution[] = [
  { value: "320x240", label: "320 × 240 · lowest CPU", width: 320, height: 240 },
  { value: "640x480", label: "640 × 480 · balanced", width: 640, height: 480 },
  { value: "1280x720", label: "1280 × 720 · detailed", width: 1280, height: 720 },
];

export const poseInferenceResolutionOptions: FrameResolution[] = [
  { value: "160x120", label: "160 × 120 · fastest", width: 160, height: 120 },
  { value: "256x192", label: "256 × 192 · balanced", width: 256, height: 192 },
  { value: "384x288", label: "384 × 288 · detailed", width: 384, height: 288 },
];

export const defaultPoseSettings: PoseSettings = {
  captureResolution: poseCaptureResolutionOptions[1] ?? {
    value: "640x480",
    label: "640 × 480 · balanced",
    width: 640,
    height: 480,
  },
  delegate: "GPU",
  deviceId: "",
  inferenceFramesPerSecond: 24,
  inferenceResolution: poseInferenceResolutionOptions[1] ?? {
    value: "256x192",
    label: "256 × 192 · balanced",
    width: 256,
    height: 192,
  },
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
  mirrored: true,
};

type CameraPhase = "off" | "starting" | "on";
type TrackingPhase = "off" | "loading" | "ready";

interface LatencySample {
  recordedAt: number;
  value: number;
}

/** Coordinates webcam capture, pose inference, and demand-rendered Pixi updates. */
export function usePoseSession(settings: PoseSettings) {
  const overlayHostRef = useRef<HTMLDivElement>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const latencyOutputRef = useRef<HTMLOutputElement>(null);
  const headCenterOutputRef = useRef<HTMLOutputElement>(null);
  const headRollOutputRef = useRef<HTMLOutputElement>(null);
  const headYawOutputRef = useRef<HTMLOutputElement>(null);
  const headPitchOutputRef = useRef<HTMLOutputElement>(null);
  const rendererRef = useRef<PixiPoseRenderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const trackingActiveRef = useRef(false);
  const frameInFlightRef = useRef(false);
  const lastCapturedVideoTimeRef = useRef(-1);
  const lastSentAtRef = useRef(-1);
  const lastTimestampRef = useRef(-1);
  const latencySamplesRef = useRef<LatencySample[]>([]);
  const settingsRef = useRef(settings);
  const hasPoseRef = useRef(false);
  const headPoseAvailableRef = useRef(false);
  const latestHeadPoseSignalsRef = useRef<HeadPoseSignals | null>(null);
  const neutralHeadPoseRef = useRef<HeadPoseSignals | null>(null);
  const smoothedHeadPoseRef = useRef<HeadPoseMetrics | null>(null);
  const [cameraPhase, setCameraPhase] = useState<CameraPhase>("off");
  const [trackingPhase, setTrackingPhase] = useState<TrackingPhase>("off");
  const [rendererReady, setRendererReady] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [actualCaptureSize, setActualCaptureSize] = useState("Not started");
  const [hasPose, setHasPose] = useState(false);
  const [hasHeadPose, setHasHeadPose] = useState(false);
  const [hasNeutralBaseline, setHasNeutralBaseline] = useState(false);
  const [status, setStatus] = useState("Ready. Camera access begins only when requested.");
  const [error, setError] = useState<string | null>(null);
  settingsRef.current = settings;

  /** Changes pose-presence UI only when presence crosses between true and false. */
  const updatePosePresence = useCallback((nextHasPose: boolean): void => {
    if (hasPoseRef.current === nextHasPose) {
      return;
    }
    hasPoseRef.current = nextHasPose;
    setHasPose(nextHasPose);
  }, []);

  /** Updates calibration availability only when the sparse face signal appears or disappears. */
  const updateHeadPoseAvailability = useCallback((available: boolean): void => {
    if (headPoseAvailableRef.current === available) {
      return;
    }
    headPoseAvailableRef.current = available;
    setHasHeadPose(available);
  }, []);

  /** Writes live head metrics without making React reconcile on every inference result. */
  const writeHeadPoseOutputs = useCallback(
    (signals: HeadPoseSignals | null, metrics: HeadPoseMetrics | null): void => {
      if (!signals) {
        setOutputValue(headCenterOutputRef.current, "—");
        setOutputValue(headRollOutputRef.current, "—");
        setOutputValue(headYawOutputRef.current, "—");
        setOutputValue(headPitchOutputRef.current, "—");
        return;
      }

      const center = calculateViewerHeadCenter({
        mirrored: settingsRef.current.mirrored,
        signals,
      });
      setOutputValue(
        headCenterOutputRef.current,
        `X ${formatProportional(center.x)}, Y ${formatProportional(center.y)}`,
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
        previewHost.dataset.headCenterX = center.x.toFixed(3);
        previewHost.dataset.headCenterY = center.y.toFixed(3);
      }
    },
    [],
  );

  /** Clears the current head sample while retaining a valid camera-specific neutral baseline. */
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

  /** Calculates, calibrates, smooths, and presents head pose from the current body result. */
  const updateHeadPose = useCallback(
    ({
      landmarks,
      videoHeight,
      videoWidth,
    }: {
      landmarks: Float32Array;
      videoHeight: number;
      videoWidth: number;
    }): HeadPoseMetrics | null => {
      const signals = calculatePoseHeadPoseSignals({ landmarks, videoHeight, videoWidth });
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

  /** Captures the current orientation as the zero point for all three rotation controls. */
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
    setStatus("Neutral head position set. Pose angles are now relative to this frame.");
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

  /** Records a rolling one-second inference average directly into an output element. */
  const updateLatency = useCallback((latencyMilliseconds: number): void => {
    const now = performance.now();
    const samples = latencySamplesRef.current;
    samples.push({ recordedAt: now, value: latencyMilliseconds });
    while (samples[0] && now - samples[0].recordedAt > 1_000) {
      samples.shift();
    }
    const average = samples.reduce((total, sample) => total + sample.value, 0) / samples.length;
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = `Pose ${average.toFixed(1)} ms`;
      latencyOutputRef.current.textContent = `Pose ${average.toFixed(1)} ms`;
    }
  }, []);

  /** Captures at most one resized bitmap while the worker owns the previous frame. */
  const captureFrame = useCallback(function captureFrame(animationTime: number): void {
    if (!trackingActiveRef.current) {
      return;
    }
    animationFrameRef.current = requestAnimationFrame(captureFrame);

    const video = videoRef.current;
    const worker = workerRef.current;
    const currentSettings = settingsRef.current;
    const minimumInterval = 1_000 / currentSettings.inferenceFramesPerSecond;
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
    void createImageBitmap(video, 0, 0, video.videoWidth, video.videoHeight, {
      resizeWidth: currentSettings.inferenceResolution.width,
      resizeHeight: currentSettings.inferenceResolution.height,
      resizeQuality: "low",
    })
      .then((frame) => {
        const activeWorker = workerRef.current;
        if (!trackingActiveRef.current || !activeWorker || activeWorker !== worker) {
          frame.close();
          frameInFlightRef.current = false;
          return;
        }
        const timestampMilliseconds = Math.max(performance.now(), lastTimestampRef.current + 0.01);
        lastTimestampRef.current = timestampMilliseconds;
        const request: PoseLandmarkerWorkerRequest = {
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

  /** Stops and discards pose inference without touching the webcam stream. */
  const stopPoseTracking = useCallback((): void => {
    trackingActiveRef.current = false;
    frameInFlightRef.current = false;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    const worker = workerRef.current;
    if (worker) {
      const request: PoseLandmarkerWorkerRequest = { type: "dispose" };
      worker.postMessage(request);
      worker.terminate();
      workerRef.current = null;
    }
    rendererRef.current?.clear();
    clearCurrentHeadPose();
    latencySamplesRef.current = [];
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = "Pose — ms";
      latencyOutputRef.current.textContent = "Pose — ms";
    }
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.poseCount = "0";
      previewHost.dataset.worldLandmarkCount = "0";
      delete previewHost.dataset.landmarkSequence;
    }
    updatePosePresence(false);
    setTrackingPhase("off");
    setStatus(streamRef.current ? "Webcam preview is running." : "Camera and tracking are off.");
  }, [clearCurrentHeadPose, updatePosePresence]);

  /** Requests a constrained webcam stream and reports the browser-selected resolution. */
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
      setStatus("Webcam preview is running. Start pose tracking when ready.");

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

  /** Stops both inference and every camera track owned by this page. */
  const stopWebcam = useCallback((): void => {
    stopPoseTracking();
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
    setStatus("Camera and tracking are off.");
  }, [clearNeutralBaseline, stopPoseTracking]);

  /** Creates a fresh worker configured for one pose and no segmentation masks. */
  const startPoseTracking = useCallback((): void => {
    if (cameraPhase !== "on" || !rendererReady || workerRef.current) {
      return;
    }
    setError(null);
    setTrackingPhase("loading");
    setStatus("Loading MediaPipe Pose Landmarker Lite in a worker…");
    updatePosePresence(false);
    const worker = new Worker(new URL("../../workers/poseLandmarker.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<PoseLandmarkerWorkerResponse>): void => {
      if (workerRef.current !== worker) {
        return;
      }
      const response = event.data;
      if (response.type === "ready") {
        rendererRef.current?.setConnections(response.connections);
        trackingActiveRef.current = true;
        frameInFlightRef.current = false;
        lastCapturedVideoTimeRef.current = -1;
        lastSentAtRef.current = -1;
        lastTimestampRef.current = -1;
        setTrackingPhase("ready");
        setStatus("Pose tracking is active in a background worker.");
        animationFrameRef.current = requestAnimationFrame(captureFrame);
        return;
      }
      if (response.type === "error") {
        setError(response.message);
        stopPoseTracking();
        return;
      }

      frameInFlightRef.current = false;
      updateLatency(response.latencyMilliseconds);
      const poseDetected = Boolean(response.normalizedLandmarks);
      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.poseCount = poseDetected ? "1" : "0";
        previewHost.dataset.worldLandmarkCount = String(
          Math.floor((response.worldLandmarks?.length ?? 0) / POSE_LANDMARK_VALUE_COUNT),
        );
        previewHost.dataset.landmarkSequence = String(response.sequence);
      }
      updatePosePresence(poseDetected);
      if (!response.normalizedLandmarks) {
        clearCurrentHeadPose();
        rendererRef.current?.clear();
        return;
      }
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const headPose = updateHeadPose({
        landmarks: response.normalizedLandmarks,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
      });
      rendererRef.current?.update({
        headPose,
        landmarks: response.normalizedLandmarks,
        mirrored: settingsRef.current.mirrored,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
      });
    };

    worker.onerror = (workerError): void => {
      setError(workerError.message || "The pose landmark worker stopped unexpectedly.");
      stopPoseTracking();
    };

    const currentSettings = settingsRef.current;
    const request: PoseLandmarkerWorkerRequest = {
      type: "initialize",
      configuration: {
        delegate: currentSettings.delegate,
        minPoseDetectionConfidence: currentSettings.minPoseDetectionConfidence,
        minPosePresenceConfidence: currentSettings.minPosePresenceConfidence,
        minTrackingConfidence: currentSettings.minTrackingConfidence,
        numPoses: 1,
        outputSegmentationMasks: false,
      },
    };
    worker.postMessage(request);
  }, [
    cameraPhase,
    captureFrame,
    clearCurrentHeadPose,
    rendererReady,
    stopPoseTracking,
    updateHeadPose,
    updateLatency,
    updatePosePresence,
  ]);

  useEffect(() => {
    const host = overlayHostRef.current;
    if (!host) {
      return;
    }
    const renderer = new PixiPoseRenderer();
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
            : "The Pose renderer could not start.",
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
      trackingActiveRef.current = false;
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
    error,
    hasHeadPose,
    hasNeutralBaseline,
    hasPose,
    headCenterOutputRef,
    headPitchOutputRef,
    headRollOutputRef,
    headYawOutputRef,
    latencyOutputRef,
    overlayHostRef,
    previewHostRef,
    rendererReady,
    setNeutralBaseline,
    startPoseTracking,
    startWebcam,
    status,
    stopPoseTracking,
    stopWebcam,
    trackingPhase,
    videoRef,
  };
}

/** Waits for video dimensions with a bounded failure instead of a hanging UI. */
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

/** Gives common camera failures useful messages while retaining unknown details. */
function describeCameraError(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Webcam permission was denied. Allow camera access for this site, then try again.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No webcam matched the selected capture settings.";
  }
  return error instanceof Error ? error.message : "The webcam could not be started.";
}

/** Keeps output.value and visible text synchronized for assistive-technology support. */
function setOutputValue(output: HTMLOutputElement | null, value: string): void {
  if (!output) {
    return;
  }
  output.value = value;
  output.textContent = value;
}

/** Formats a signed angle while avoiding a distracting negative zero near neutral. */
function formatSigned(value: number, suffix: string): string {
  const displayValue = Math.abs(value) < 0.05 ? 0 : value;
  return `${displayValue >= 0 ? "+" : ""}${displayValue.toFixed(1)}${suffix}`;
}

/** Formats a bounded proportional coordinate without displaying negative zero at frame center. */
function formatProportional(value: number): string {
  return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
}
