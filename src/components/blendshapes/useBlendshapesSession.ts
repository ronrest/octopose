import { useCallback, useEffect, useRef, useState } from "react";
import { blendshapeNames } from "../../blendshapes/blendshapeCatalog";
import type {
  BlendshapeLandmarkerWorkerRequest,
  BlendshapeLandmarkerWorkerResponse,
} from "../../blendshapes/blendshapeLandmarkerMessages";
import { PixiFaceMeshRenderer } from "../../rendering/PixiFaceMeshRenderer";

export interface FrameResolution {
  height: number;
  label: string;
  value: string;
  width: number;
}

export interface BlendshapesSettings {
  captureResolution: FrameResolution;
  delegate: "CPU" | "GPU";
  deviceId: string;
  highlightThreshold: number;
  inferenceFramesPerSecond: number;
  inferenceResolution: FrameResolution;
  minFaceDetectionConfidence: number;
  minFacePresenceConfidence: number;
  minTrackingConfidence: number;
  mirrored: boolean;
}

export const captureResolutionOptions: FrameResolution[] = [
  { value: "320x240", label: "320 × 240 · lowest CPU", width: 320, height: 240 },
  { value: "640x480", label: "640 × 480 · balanced", width: 640, height: 480 },
  { value: "1280x720", label: "1280 × 720 · detailed", width: 1280, height: 720 },
];

export const inferenceResolutionOptions: FrameResolution[] = [
  { value: "128x128", label: "128 × 128 · fastest", width: 128, height: 128 },
  { value: "256x256", label: "256 × 256 · balanced", width: 256, height: 256 },
  { value: "384x384", label: "384 × 384 · detailed", width: 384, height: 384 },
];

export const defaultBlendshapesSettings: BlendshapesSettings = {
  captureResolution: captureResolutionOptions[1] ?? {
    value: "640x480",
    label: "640 × 480 · balanced",
    width: 640,
    height: 480,
  },
  delegate: "GPU",
  deviceId: "",
  highlightThreshold: 0.5,
  inferenceFramesPerSecond: 24,
  inferenceResolution: inferenceResolutionOptions[1] ?? {
    value: "256x256",
    label: "256 × 256 · balanced",
    width: 256,
    height: 256,
  },
  minFaceDetectionConfidence: 0.5,
  minFacePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
  mirrored: true,
};

type CameraPhase = "off" | "starting" | "on";
type TrackingPhase = "off" | "loading" | "ready";

interface LatencySample {
  recordedAt: number;
  value: number;
}

/** Coordinates webcam capture, worker inference, score presentation, and the Pixi face overlay. */
export function useBlendshapesSession(settings: BlendshapesSettings) {
  const blendshapeHostRef = useRef<HTMLElement>(null);
  const meshHostRef = useRef<HTMLDivElement>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const latencyOutputRef = useRef<HTMLOutputElement>(null);
  const rendererRef = useRef<PixiFaceMeshRenderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const trackingActiveRef = useRef(false);
  const frameInFlightRef = useRef(false);
  const lastCapturedVideoTimeRef = useRef(-1);
  const lastSentAtRef = useRef(-1);
  const lastTimestampRef = useRef(-1);
  const latencySamplesRef = useRef<LatencySample[]>([]);
  const latestBlendshapesRef = useRef<Float32Array | null>(null);
  const settingsRef = useRef(settings);
  const hasFaceRef = useRef(false);
  const [cameraPhase, setCameraPhase] = useState<CameraPhase>("off");
  const [trackingPhase, setTrackingPhase] = useState<TrackingPhase>("off");
  const [rendererReady, setRendererReady] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [actualCaptureSize, setActualCaptureSize] = useState("Not started");
  const [hasFace, setHasFace] = useState(false);
  const [status, setStatus] = useState("Ready. Camera access begins only when requested.");
  const [error, setError] = useState<string | null>(null);
  settingsRef.current = settings;

  /** Changes face-presence state only when it crosses between present and absent. */
  const updateFacePresence = useCallback((nextHasFace: boolean): void => {
    if (hasFaceRef.current === nextHasFace) {
      return;
    }
    hasFaceRef.current = nextHasFace;
    setHasFace(nextHasFace);
  }, []);

  /** Records a rolling one-second inference average without causing a React render per result. */
  const updateLatency = useCallback((latencyMilliseconds: number): void => {
    const now = performance.now();
    const samples = latencySamplesRef.current;
    samples.push({ recordedAt: now, value: latencyMilliseconds });
    while (samples[0] && now - samples[0].recordedAt > 1_000) {
      samples.shift();
    }
    const average = samples.reduce((total, sample) => total + sample.value, 0) / samples.length;
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = `Blend ${average.toFixed(1)} ms`;
      latencyOutputRef.current.textContent = `Blend ${average.toFixed(1)} ms`;
    }
  }, []);

  /** Captures at most one resized camera frame while the worker owns the previous bitmap. */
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
        const request: BlendshapeLandmarkerWorkerRequest = {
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

  /** Stops and discards the current worker while leaving the webcam preview available. */
  const stopMotionCapture = useCallback((): void => {
    trackingActiveRef.current = false;
    frameInFlightRef.current = false;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    const worker = workerRef.current;
    if (worker) {
      const request: BlendshapeLandmarkerWorkerRequest = { type: "dispose" };
      worker.postMessage(request);
      worker.terminate();
      workerRef.current = null;
    }
    rendererRef.current?.clear();
    latestBlendshapesRef.current = null;
    renderBlendshapeScores({
      host: blendshapeHostRef.current,
      scores: null,
      threshold: settingsRef.current.highlightThreshold,
    });
    latencySamplesRef.current = [];
    if (latencyOutputRef.current) {
      latencyOutputRef.current.value = "Blend — ms";
      latencyOutputRef.current.textContent = "Blend — ms";
    }
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.faceCount = "0";
      delete previewHost.dataset.blendshapeSequence;
    }
    updateFacePresence(false);
    setTrackingPhase("off");
    setStatus(streamRef.current ? "Webcam preview is running." : "Camera and tracking are off.");
  }, [updateFacePresence]);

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
      setStatus("Webcam preview is running. Start motion capture when ready.");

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

  /** Stops inference and every camera track owned by this page. */
  const stopWebcam = useCallback((): void => {
    stopMotionCapture();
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
  }, [stopMotionCapture]);

  /** Creates a fresh single-person blendshape worker using the current inference settings. */
  const startMotionCapture = useCallback((): void => {
    if (cameraPhase !== "on" || !rendererReady || workerRef.current) {
      return;
    }
    setError(null);
    setTrackingPhase("loading");
    setStatus("Loading the MediaPipe blendshape model in a worker…");
    updateFacePresence(false);
    const worker = new Worker(
      new URL("../../workers/blendshapeLandmarker.worker.ts", import.meta.url),
      { type: "module" },
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<BlendshapeLandmarkerWorkerResponse>): void => {
      if (workerRef.current !== worker) {
        return;
      }
      const response = event.data;
      if (response.type === "ready") {
        rendererRef.current?.setConnectors(response.connectors);
        trackingActiveRef.current = true;
        frameInFlightRef.current = false;
        lastCapturedVideoTimeRef.current = -1;
        lastSentAtRef.current = -1;
        lastTimestampRef.current = -1;
        setTrackingPhase("ready");
        setStatus("Blendshape capture is active in a background worker.");
        animationFrameRef.current = requestAnimationFrame(captureFrame);
        return;
      }
      if (response.type === "error") {
        setError(response.message);
        stopMotionCapture();
        return;
      }

      frameInFlightRef.current = false;
      updateLatency(response.latencyMilliseconds);
      const hasCompleteFace = Boolean(response.landmarks && response.blendshapes);
      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.faceCount = hasCompleteFace ? "1" : "0";
        previewHost.dataset.blendshapeSequence = String(response.sequence);
      }
      updateFacePresence(hasCompleteFace);
      latestBlendshapesRef.current = response.blendshapes;
      renderBlendshapeScores({
        host: blendshapeHostRef.current,
        scores: response.blendshapes,
        threshold: settingsRef.current.highlightThreshold,
      });

      if (!response.landmarks) {
        rendererRef.current?.clear();
        return;
      }
      const video = videoRef.current;
      if (!video) {
        return;
      }
      rendererRef.current?.update({
        landmarks: response.landmarks,
        mirrored: settingsRef.current.mirrored,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
      });
    };

    worker.onerror = (workerError): void => {
      setError(workerError.message || "The blendshape worker stopped unexpectedly.");
      stopMotionCapture();
    };

    const currentSettings = settingsRef.current;
    const request: BlendshapeLandmarkerWorkerRequest = {
      type: "initialize",
      configuration: {
        delegate: currentSettings.delegate,
        minFaceDetectionConfidence: currentSettings.minFaceDetectionConfidence,
        minFacePresenceConfidence: currentSettings.minFacePresenceConfidence,
        minTrackingConfidence: currentSettings.minTrackingConfidence,
      },
    };
    worker.postMessage(request);
  }, [
    cameraPhase,
    captureFrame,
    rendererReady,
    stopMotionCapture,
    updateFacePresence,
    updateLatency,
  ]);

  useEffect(() => {
    const host = meshHostRef.current;
    if (!host) {
      return;
    }
    const renderer = new PixiFaceMeshRenderer();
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
            : "The blendshape preview renderer could not start.",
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
  }, [settings.mirrored]);

  useEffect(() => {
    renderBlendshapeScores({
      host: blendshapeHostRef.current,
      scores: latestBlendshapesRef.current,
      threshold: settings.highlightThreshold,
    });
  }, [settings.highlightThreshold]);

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
    blendshapeHostRef,
    cameraDevices,
    cameraPhase,
    error,
    hasFace,
    latencyOutputRef,
    meshHostRef,
    previewHostRef,
    rendererReady,
    startMotionCapture,
    startWebcam,
    status,
    stopMotionCapture,
    stopWebcam,
    trackingPhase,
    videoRef,
  };
}

/**
 * Writes one score frame into stable semantic DOM rows and applies the user's highlight threshold.
 *
 * This avoids asking React to reconcile 52 animated readings on every inference result.
 */
function renderBlendshapeScores({
  host,
  scores,
  threshold,
}: {
  host: HTMLElement | null;
  scores: Float32Array | null;
  threshold: number;
}): void {
  if (!host) {
    return;
  }

  let detectedCount = 0;
  const rows = host.querySelectorAll<HTMLElement>("[data-blendshape-index]");
  for (const row of rows) {
    const index = Number(row.dataset.blendshapeIndex);
    const score = scores?.[index] ?? 0;
    const detected = scores !== null && score > threshold;
    if (detected) {
      detectedCount += 1;
    }
    row.style.setProperty("--blendshape-score", String(score));
    row.classList.toggle("is-detected", detected);

    const meter = row.querySelector<HTMLMeterElement>("meter");
    if (meter) {
      meter.value = score;
    }
    const output = row.querySelector<HTMLOutputElement>("output");
    if (output) {
      const formattedScore = score.toFixed(3);
      output.value = formattedScore;
      output.textContent = formattedScore;
    }
  }

  host.dataset.detectedCount = String(detectedCount);
  const totalOutput = host.querySelector<HTMLOutputElement>("[data-detected-total]");
  if (totalOutput) {
    const summary = `${detectedCount} / ${blendshapeNames.length} above threshold`;
    totalOutput.value = summary;
    totalOutput.textContent = summary;
  }
}

/** Waits for video dimensions with a bounded failure rather than leaving the UI loading forever. */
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

/** Gives common webcam failures a useful message while retaining unknown browser details. */
function describeCameraError(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Webcam permission was denied. Allow camera access for this site, then try again.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No webcam matched the selected capture settings.";
  }
  return error instanceof Error ? error.message : "The webcam could not be started.";
}
