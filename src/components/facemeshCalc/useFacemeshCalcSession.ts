import { useCallback, useEffect, useRef, useState } from "react";
import type {
  FacemeshCalcWorkerRequest,
  FacemeshCalcWorkerResponse,
} from "../../facemeshCalc/faceLandmarkerMessages";
import {
  calculateFacemeshValues,
  createFacemeshRestBaseline,
  type FacemeshCalculatedValues,
  type FacemeshRestBaseline,
} from "../../facemeshCalc/facemeshCalculatedValues";
import { PixiFaceMeshRenderer } from "../../rendering/PixiFaceMeshRenderer";

export interface FrameResolution {
  height: number;
  label: string;
  value: string;
  width: number;
}

export interface FacemeshCalcSettings {
  captureResolution: FrameResolution;
  delegate: "CPU" | "GPU";
  deviceId: string;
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

export const defaultFacemeshCalcSettings: FacemeshCalcSettings = {
  captureResolution: captureResolutionOptions[1] ?? {
    value: "640x480",
    label: "640 × 480 · balanced",
    width: 640,
    height: 480,
  },
  delegate: "GPU",
  deviceId: "",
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

interface CalculatedValueBinding {
  path: string;
  read: (values: FacemeshCalculatedValues) => number;
}

interface CalculatedDashboardFrame {
  baselineReady: boolean;
  calculationMilliseconds: number | null;
  landmarkSequence: number | null;
  values: FacemeshCalculatedValues | null;
}

interface CalculatedDashboardElements {
  host: HTMLElement;
  readings: Array<{
    binding: CalculatedValueBinding;
    meter: HTMLMeterElement | null;
    output: HTMLOutputElement | null;
  }>;
  summary: HTMLOutputElement | null;
}

interface InFlightCycleTiming {
  captureStartedAt: number;
  snapshotReadyAt: number | null;
}

interface ProcessedCycleTiming {
  calculationMilliseconds: number;
  captureStartedAt: number;
  landmarkPackingMilliseconds: number;
  modelMilliseconds: number;
  postProcessingMilliseconds: number;
  processingCompletedAt: number;
  snapshotMilliseconds: number;
  workerOverheadMilliseconds: number;
}

interface CycleTimingBreakdown {
  calculationMilliseconds: number;
  completeCycleMilliseconds: number;
  landmarkPackingMilliseconds: number;
  modelMilliseconds: number;
  nextFrameWaitMilliseconds: number;
  postProcessingMilliseconds: number;
  snapshotMilliseconds: number;
  workerOverheadMilliseconds: number;
}

interface CycleTimingSample extends CycleTimingBreakdown {
  recordedAt: number;
}

type CycleTimingMetric = keyof CycleTimingBreakdown;

const calculatedDashboardRefreshIntervalMilliseconds = 100;
const timingDisplayRefreshIntervalMilliseconds = 250;
const timingSampleWindowMilliseconds = 1_000;

const calculatedValueBindings: CalculatedValueBinding[] = [
  { path: "eyes.open.left", read: (values) => values.eyes.open.left },
  { path: "eyes.open.right", read: (values) => values.eyes.open.right },
  { path: "eyes.gaze.horizontal", read: (values) => values.eyes.gaze.horizontal },
  { path: "eyes.gaze.vertical", read: (values) => values.eyes.gaze.vertical },
  { path: "eyebrows.open.left", read: (values) => values.eyebrows.open.left },
  { path: "eyebrows.open.right", read: (values) => values.eyebrows.open.right },
  { path: "mouth.width", read: (values) => values.mouth.width },
  { path: "mouth.open", read: (values) => values.mouth.open },
  { path: "mouth.smiling", read: (values) => values.mouth.smiling },
];

const cycleTimingMetrics: CycleTimingMetric[] = [
  "completeCycleMilliseconds",
  "snapshotMilliseconds",
  "modelMilliseconds",
  "landmarkPackingMilliseconds",
  "workerOverheadMilliseconds",
  "calculationMilliseconds",
  "postProcessingMilliseconds",
  "nextFrameWaitMilliseconds",
];

/** Coordinates this endpoint's camera, worker, calibration, metrics, and Pixi lifecycle. */
export function useFacemeshCalcSession(settings: FacemeshCalcSettings) {
  const calculatedValuesHostRef = useRef<HTMLElement>(null);
  const timingMetricsHostRef = useRef<HTMLElement>(null);
  const meshHostRef = useRef<HTMLDivElement>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const latencyOutputRef = useRef<HTMLOutputElement>(null);
  const rendererRef = useRef<PixiFaceMeshRenderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const dashboardRenderTimerRef = useRef<number | null>(null);
  const trackingActiveRef = useRef(false);
  const frameInFlightRef = useRef(false);
  const calculatedDashboardElementsRef = useRef<CalculatedDashboardElements | null>(null);
  const pendingCalculatedDashboardFrameRef = useRef<CalculatedDashboardFrame | null>(null);
  const calculatedDashboardLastRenderedAtRef = useRef(-Number.POSITIVE_INFINITY);
  const timingMetricOutputsRef = useRef<Map<CycleTimingMetric, HTMLOutputElement>>(new Map());
  const timingSamplesRef = useRef<CycleTimingSample[]>([]);
  const timingDisplayLastRenderedAtRef = useRef(-Number.POSITIVE_INFINITY);
  const activeCycleTimingRef = useRef<InFlightCycleTiming | null>(null);
  const processedCycleTimingRef = useRef<ProcessedCycleTiming | null>(null);
  const lastCapturedVideoTimeRef = useRef(-1);
  const lastSentAtRef = useRef(-1);
  const lastTimestampRef = useRef(-1);
  const latencySamplesRef = useRef<LatencySample[]>([]);
  const latencyLastRenderedAtRef = useRef(-Number.POSITIVE_INFINITY);
  const settingsRef = useRef(settings);
  const hasFaceRef = useRef(false);
  const baselineRef = useRef<FacemeshRestBaseline | null>(null);
  const latestLandmarksRef = useRef<Float32Array | null>(null);
  const latestLandmarkSequenceRef = useRef(0);
  const latestCalculatedValuesRef = useRef<FacemeshCalculatedValues | null>(null);
  const [cameraPhase, setCameraPhase] = useState<CameraPhase>("off");
  const [trackingPhase, setTrackingPhase] = useState<TrackingPhase>("off");
  const [rendererReady, setRendererReady] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [actualCaptureSize, setActualCaptureSize] = useState("Not started");
  const [hasFace, setHasFace] = useState(false);
  const [baselineReady, setBaselineReady] = useState(false);
  const [status, setStatus] = useState("Ready. Camera access begins only when requested.");
  const [error, setError] = useState<string | null>(null);
  settingsRef.current = settings;

  /** Changes face-presence UI only when presence crosses between true and false. */
  const updateFacePresence = useCallback((nextHasFace: boolean): void => {
    if (hasFaceRef.current === nextHasFace) {
      return;
    }
    hasFaceRef.current = nextHasFace;
    setHasFace(nextHasFace);
  }, []);

  /** Flushes the latest calculated values into cached DOM nodes without repeated selector work. */
  const flushCalculatedDashboard = useCallback((): void => {
    dashboardRenderTimerRef.current = null;
    const elements = calculatedDashboardElementsRef.current;
    const frame = pendingCalculatedDashboardFrameRef.current;
    if (!elements || !frame) {
      return;
    }
    pendingCalculatedDashboardFrameRef.current = null;
    calculatedDashboardLastRenderedAtRef.current = performance.now();
    renderCalculatedValues({ elements, frame });
  }, []);

  /**
   * Keeps calculations at inference rate while limiting the visual dashboard to ten paints/second.
   */
  const queueCalculatedDashboard = useCallback(
    ({
      frame,
      renderImmediately,
    }: {
      frame: CalculatedDashboardFrame;
      renderImmediately: boolean;
    }): void => {
      pendingCalculatedDashboardFrameRef.current = frame;
      const elapsed = performance.now() - calculatedDashboardLastRenderedAtRef.current;
      if (renderImmediately || elapsed >= calculatedDashboardRefreshIntervalMilliseconds) {
        if (dashboardRenderTimerRef.current !== null) {
          window.clearTimeout(dashboardRenderTimerRef.current);
          dashboardRenderTimerRef.current = null;
        }
        flushCalculatedDashboard();
        return;
      }
      if (dashboardRenderTimerRef.current === null) {
        dashboardRenderTimerRef.current = window.setTimeout(
          flushCalculatedDashboard,
          calculatedDashboardRefreshIntervalMilliseconds - elapsed,
        );
      }
    },
    [flushCalculatedDashboard],
  );

  /** Records a rolling one-second inference average while limiting badge paints to four per second. */
  const updateLatency = useCallback((latencyMilliseconds: number): void => {
    const now = performance.now();
    const samples = latencySamplesRef.current;
    samples.push({ recordedAt: now, value: latencyMilliseconds });
    while (samples[0] && now - samples[0].recordedAt > 1_000) {
      samples.shift();
    }
    if (now - latencyLastRenderedAtRef.current < timingDisplayRefreshIntervalMilliseconds) {
      return;
    }
    const average = samples.reduce((total, sample) => total + sample.value, 0) / samples.length;
    if (latencyOutputRef.current) {
      setOutputText(latencyOutputRef.current, `Face ${average.toFixed(1)} ms`);
    }
    latencyLastRenderedAtRef.current = now;
  }, []);

  /** Publishes rolling one-second cycle averages into cached timing outputs at four updates/second. */
  const renderCycleTimingAverages = useCallback((now: number): void => {
    if (now - timingDisplayLastRenderedAtRef.current < timingDisplayRefreshIntervalMilliseconds) {
      return;
    }
    const samples = timingSamplesRef.current;
    if (samples.length === 0) {
      return;
    }
    const outputs = timingMetricOutputsRef.current;
    for (const metric of cycleTimingMetrics) {
      const average = samples.reduce((total, sample) => total + sample[metric], 0) / samples.length;
      const suffix =
        metric === "completeCycleMilliseconds" && average > 0
          ? ` · ${(1_000 / average).toFixed(1)} FPS`
          : "";
      setOutputText(outputs.get(metric) ?? null, `${average.toFixed(1)} ms${suffix}`);
    }
    if (timingMetricsHostRef.current) {
      timingMetricsHostRef.current.dataset.cycleSampleCount = String(samples.length);
    }
    timingDisplayLastRenderedAtRef.current = now;
  }, []);

  /** Closes the previous capture-to-capture cycle when the following snapshot begins. */
  const finalizePreviousCycle = useCallback(
    (nextCaptureStartedAt: number): void => {
      const processed = processedCycleTimingRef.current;
      if (!processed) {
        return;
      }
      processedCycleTimingRef.current = null;
      const sample: CycleTimingSample = {
        calculationMilliseconds: processed.calculationMilliseconds,
        completeCycleMilliseconds: nextCaptureStartedAt - processed.captureStartedAt,
        landmarkPackingMilliseconds: processed.landmarkPackingMilliseconds,
        modelMilliseconds: processed.modelMilliseconds,
        nextFrameWaitMilliseconds: Math.max(
          nextCaptureStartedAt - processed.processingCompletedAt,
          0,
        ),
        postProcessingMilliseconds: processed.postProcessingMilliseconds,
        recordedAt: nextCaptureStartedAt,
        snapshotMilliseconds: processed.snapshotMilliseconds,
        workerOverheadMilliseconds: processed.workerOverheadMilliseconds,
      };
      const samples = timingSamplesRef.current;
      samples.push(sample);
      while (
        samples[0] &&
        nextCaptureStartedAt - samples[0].recordedAt > timingSampleWindowMilliseconds
      ) {
        samples.shift();
      }
      renderCycleTimingAverages(nextCaptureStartedAt);
    },
    [renderCycleTimingAverages],
  );

  /** Clears active and rolling cycle timing when motion capture stops or restarts. */
  const resetCycleTimingMetrics = useCallback((): void => {
    activeCycleTimingRef.current = null;
    processedCycleTimingRef.current = null;
    timingSamplesRef.current = [];
    timingDisplayLastRenderedAtRef.current = -Number.POSITIVE_INFINITY;
    for (const output of timingMetricOutputsRef.current.values()) {
      setOutputText(output, "—");
    }
    if (timingMetricsHostRef.current) {
      timingMetricsHostRef.current.dataset.cycleSampleCount = "0";
    }
  }, []);

  /** Calculates every raw packet immediately, then queues only its visual presentation. */
  const updateCalculatedValues = useCallback(
    ({
      landmarkSequence,
      landmarks,
      renderImmediately,
    }: {
      landmarkSequence: number | null;
      landmarks: Float32Array | null;
      renderImmediately: boolean;
    }): number => {
      const baseline = baselineRef.current;
      const video = videoRef.current;
      if (!baseline || !landmarks || !video) {
        latestCalculatedValuesRef.current = null;
        queueCalculatedDashboard({
          frame: {
            baselineReady: Boolean(baseline),
            calculationMilliseconds: null,
            landmarkSequence: null,
            values: null,
          },
          renderImmediately,
        });
        return 0;
      }

      // DESIGN CHOICE: 0015 calculate Face Mesh metrics inline after rearming capture.
      // (See docs/design_choices/0015_inline_facemesh_metrics.md).
      // This fixed-cost calculation is substantially cheaper than a second worker round trip.
      // DESIGN CHOICE: 0016 throttle only the visual calculated-values dashboard.
      // (See docs/design_choices/0016_throttle_facemesh_diagnostics.md).
      // The current typed value remains full-rate; native meters and text paint at 10 Hz.
      const startedAt = performance.now();
      const values = calculateFacemeshValues({
        baseline,
        landmarks,
        mirrored: settingsRef.current.mirrored,
        videoHeight: video.videoHeight,
        videoWidth: video.videoWidth,
      });
      const durationMilliseconds = performance.now() - startedAt;
      latestCalculatedValuesRef.current = values;
      queueCalculatedDashboard({
        frame: {
          baselineReady: true,
          calculationMilliseconds: durationMilliseconds,
          landmarkSequence,
          values,
        },
        renderImmediately,
      });
      return durationMilliseconds;
    },
    [queueCalculatedDashboard],
  );

  /** Keeps capture armed while allowing only one resized bitmap and inference to be in flight. */
  const captureFrame = useCallback(
    function captureFrame(animationTime: number): void {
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

      const captureStartedAt = performance.now();
      finalizePreviousCycle(captureStartedAt);
      activeCycleTimingRef.current = {
        captureStartedAt,
        snapshotReadyAt: null,
      };
      frameInFlightRef.current = true;
      lastSentAtRef.current = animationTime;
      lastCapturedVideoTimeRef.current = video.currentTime;
      void createImageBitmap(video, 0, 0, video.videoWidth, video.videoHeight, {
        resizeWidth: currentSettings.inferenceResolution.width,
        resizeHeight: currentSettings.inferenceResolution.height,
        resizeQuality: "low",
      })
        .then((frame) => {
          const activeTiming = activeCycleTimingRef.current;
          if (activeTiming) {
            activeTiming.snapshotReadyAt = performance.now();
          }
          const activeWorker = workerRef.current;
          if (!trackingActiveRef.current || !activeWorker || activeWorker !== worker) {
            frame.close();
            frameInFlightRef.current = false;
            activeCycleTimingRef.current = null;
            return;
          }
          const timestampMilliseconds = Math.max(
            performance.now(),
            lastTimestampRef.current + 0.01,
          );
          lastTimestampRef.current = timestampMilliseconds;
          const request: FacemeshCalcWorkerRequest = {
            type: "infer",
            frame,
            timestampMilliseconds,
          };
          activeWorker.postMessage(request, [frame]);
        })
        .catch((captureError: unknown) => {
          frameInFlightRef.current = false;
          activeCycleTimingRef.current = null;
          setError(
            captureError instanceof Error
              ? captureError.message
              : "The current camera frame could not be prepared.",
          );
        });
    },
    [finalizePreviousCycle],
  );

  /** Stops this page's worker and live values without touching its webcam or saved baseline. */
  const stopMotionCapture = useCallback((): void => {
    trackingActiveRef.current = false;
    frameInFlightRef.current = false;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    const worker = workerRef.current;
    if (worker) {
      const request: FacemeshCalcWorkerRequest = { type: "dispose" };
      worker.postMessage(request);
      worker.terminate();
      workerRef.current = null;
    }
    rendererRef.current?.clear();
    latestLandmarksRef.current = null;
    latestLandmarkSequenceRef.current = 0;
    latestCalculatedValuesRef.current = null;
    updateCalculatedValues({
      landmarkSequence: null,
      landmarks: null,
      renderImmediately: true,
    });
    latencySamplesRef.current = [];
    latencyLastRenderedAtRef.current = -Number.POSITIVE_INFINITY;
    setOutputText(latencyOutputRef.current, "Face — ms");
    resetCycleTimingMetrics();
    const previewHost = previewHostRef.current;
    if (previewHost) {
      previewHost.dataset.faceCount = "0";
      delete previewHost.dataset.landmarkSequence;
    }
    updateFacePresence(false);
    setTrackingPhase("off");
    setStatus(streamRef.current ? "Webcam preview is running." : "Camera and tracking are off.");
  }, [resetCycleTimingMetrics, updateCalculatedValues, updateFacePresence]);

  /** Removes a rest reference when the camera source is closed or replaced. */
  const clearRestBaseline = useCallback((): void => {
    baselineRef.current = null;
    setBaselineReady(false);
    updateCalculatedValues({
      landmarkSequence: null,
      landmarks: null,
      renderImmediately: true,
    });
  }, [updateCalculatedValues]);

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

  /** Stops inference, resets calibration, and closes every camera track owned by this page. */
  const stopWebcam = useCallback((): void => {
    stopMotionCapture();
    clearRestBaseline();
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
  }, [clearRestBaseline, stopMotionCapture]);

  /** Saves the latest complete face as the neutral reference and evaluates it immediately. */
  const captureRestBaseline = useCallback((): void => {
    const landmarks = latestLandmarksRef.current;
    const video = videoRef.current;
    if (!landmarks || !video) {
      setError("A complete tracked face is required before capturing the rest pose.");
      return;
    }

    const baseline = createFacemeshRestBaseline({
      landmarks,
      videoHeight: video.videoHeight,
      videoWidth: video.videoWidth,
    });
    if (!baseline) {
      setError("The current face geometry is incomplete. Face the camera and try again.");
      return;
    }
    baselineRef.current = baseline;
    setBaselineReady(true);
    setError(null);
    setStatus("Rest pose captured. Calculated values are now relative to this snapshot.");
    updateCalculatedValues({
      landmarkSequence: latestLandmarkSequenceRef.current,
      landmarks,
      renderImmediately: true,
    });
  }, [updateCalculatedValues]);

  /** Creates an independent single-person landmark worker for this endpoint. */
  const startMotionCapture = useCallback((): void => {
    if (cameraPhase !== "on" || !rendererReady || workerRef.current) {
      return;
    }
    setError(null);
    setTrackingPhase("loading");
    setStatus("Loading the MediaPipe face model in this page's worker…");
    updateFacePresence(false);
    const worker = new Worker(
      new URL("../../workers/facemeshCalcLandmarker.worker.ts", import.meta.url),
      { type: "module" },
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<FacemeshCalcWorkerResponse>): void => {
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
        setStatus("Landmark capture is active. Capture a neutral rest pose when ready.");
        animationFrameRef.current = requestAnimationFrame(captureFrame);
        return;
      }
      if (response.type === "error") {
        setError(response.message);
        stopMotionCapture();
        return;
      }

      const receivedAtMilliseconds = performance.now();
      // The continuously armed capture callback already exists. Releasing this gate first allows
      // its next animation-frame turn to acquire fresh video independently of the inline metrics.
      frameInFlightRef.current = false;
      latestLandmarksRef.current = response.landmarks;
      latestLandmarkSequenceRef.current = response.sequence;
      const calculationMilliseconds = updateCalculatedValues({
        landmarkSequence: response.sequence,
        landmarks: response.landmarks,
        renderImmediately: false,
      });

      updateLatency(response.latencyMilliseconds);
      const previewHost = previewHostRef.current;
      if (previewHost) {
        previewHost.dataset.faceCount = response.landmarks ? "1" : "0";
        previewHost.dataset.landmarkSequence = String(response.sequence);
      }
      updateFacePresence(Boolean(response.landmarks));
      if (!response.landmarks) {
        rendererRef.current?.clear();
      } else {
        const video = videoRef.current;
        if (video) {
          rendererRef.current?.update({
            landmarks: response.landmarks,
            mirrored: settingsRef.current.mirrored,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
          });
        }
      }

      const processingCompletedAt = performance.now();
      const activeTiming = activeCycleTimingRef.current;
      activeCycleTimingRef.current = null;
      if (activeTiming?.snapshotReadyAt !== null && activeTiming?.snapshotReadyAt !== undefined) {
        const responseRoundTripMilliseconds = receivedAtMilliseconds - activeTiming.snapshotReadyAt;
        processedCycleTimingRef.current = {
          calculationMilliseconds,
          captureStartedAt: activeTiming.captureStartedAt,
          landmarkPackingMilliseconds: response.landmarkPackingMilliseconds,
          modelMilliseconds: response.modelMilliseconds,
          postProcessingMilliseconds: Math.max(
            processingCompletedAt - receivedAtMilliseconds - calculationMilliseconds,
            0,
          ),
          processingCompletedAt,
          snapshotMilliseconds: activeTiming.snapshotReadyAt - activeTiming.captureStartedAt,
          workerOverheadMilliseconds: Math.max(
            responseRoundTripMilliseconds - response.latencyMilliseconds,
            0,
          ),
        };
      }
    };

    worker.onerror = (workerError): void => {
      setError(workerError.message || "The face-landmarker worker stopped unexpectedly.");
      stopMotionCapture();
    };

    const currentSettings = settingsRef.current;
    const request: FacemeshCalcWorkerRequest = {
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
    updateCalculatedValues,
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
            : "The calculated-values preview renderer could not start.",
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
    updateCalculatedValues({
      landmarkSequence: latestLandmarkSequenceRef.current || null,
      landmarks: latestLandmarksRef.current,
      renderImmediately: true,
    });
  }, [settings.mirrored, updateCalculatedValues]);

  useEffect(() => {
    const calculatedValuesHost = calculatedValuesHostRef.current;
    if (calculatedValuesHost) {
      calculatedDashboardElementsRef.current =
        createCalculatedDashboardElements(calculatedValuesHost);
      pendingCalculatedDashboardFrameRef.current = {
        baselineReady: false,
        calculationMilliseconds: null,
        landmarkSequence: null,
        values: null,
      };
      flushCalculatedDashboard();
    }

    const timingMetricsHost = timingMetricsHostRef.current;
    const timingOutputs = new Map<CycleTimingMetric, HTMLOutputElement>();
    if (timingMetricsHost) {
      for (const metric of cycleTimingMetrics) {
        const output = timingMetricsHost.querySelector<HTMLOutputElement>(
          `[data-cycle-timing="${metric}"]`,
        );
        if (output) {
          timingOutputs.set(metric, output);
        }
      }
    }
    timingMetricOutputsRef.current = timingOutputs;
    resetCycleTimingMetrics();

    return () => {
      if (dashboardRenderTimerRef.current !== null) {
        window.clearTimeout(dashboardRenderTimerRef.current);
        dashboardRenderTimerRef.current = null;
      }
      calculatedDashboardElementsRef.current = null;
      timingMetricOutputsRef.current.clear();
    };
  }, [flushCalculatedDashboard, resetCycleTimingMetrics]);

  useEffect(() => {
    return () => {
      trackingActiveRef.current = false;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (dashboardRenderTimerRef.current !== null) {
        window.clearTimeout(dashboardRenderTimerRef.current);
      }
      workerRef.current?.terminate();
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, []);

  return {
    actualCaptureSize,
    baselineReady,
    calculatedValuesHostRef,
    cameraDevices,
    cameraPhase,
    captureRestBaseline,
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
    timingMetricsHostRef,
    trackingPhase,
    videoRef,
  };
}

/** Resolves dashboard elements once so inference results do not repeat selector work. */
function createCalculatedDashboardElements(host: HTMLElement): CalculatedDashboardElements {
  return {
    host,
    readings: calculatedValueBindings.map((binding) => {
      const row = host.querySelector<HTMLElement>(`[data-calculated-path="${binding.path}"]`);
      return {
        binding,
        meter: row?.querySelector<HTMLMeterElement>("meter") ?? null,
        output: row?.querySelector<HTMLOutputElement>("output") ?? null,
      };
    }),
    summary: host.querySelector<HTMLOutputElement>("[data-calculation-summary]"),
  };
}

/** Paints the newest calculated frame into cached nodes only when displayed text changed. */
function renderCalculatedValues({
  elements,
  frame,
}: {
  elements: CalculatedDashboardElements;
  frame: CalculatedDashboardFrame;
}): void {
  const { host } = elements;
  for (const { binding, meter, output } of elements.readings) {
    const value = frame.values ? binding.read(frame.values) : null;
    if (meter) {
      const meterValue =
        value === null
          ? Number(meter.min)
          : Math.min(Math.max(value, Number(meter.min)), Number(meter.max));
      if (meter.value !== meterValue) {
        meter.value = meterValue;
      }
    }
    setOutputText(output, value === null ? "—" : value.toFixed(3));
  }

  setDataAttribute(host, "baselineReady", String(frame.baselineReady));
  setDataAttribute(host, "hasValues", String(Boolean(frame.values)));
  setDataAttribute(
    host,
    "calculationMilliseconds",
    frame.calculationMilliseconds?.toFixed(4) ?? null,
  );
  setDataAttribute(
    host,
    "calculationLandmarkSequence",
    frame.landmarkSequence === null ? null : String(frame.landmarkSequence),
  );
  const renderCount = Number(host.dataset.dashboardRenderCount ?? "0") + 1;
  setDataAttribute(host, "dashboardRenderCount", String(renderCount));

  const summaryText = frame.values
    ? `${calculatedValueBindings.length} values · ${
        frame.calculationMilliseconds?.toFixed(3) ?? "—"
      } ms`
    : frame.baselineReady
      ? "Waiting for a complete tracked face"
      : "Capture a rest pose to begin";
  setOutputText(elements.summary, summaryText);
}

/** Updates an output without the redundant textContent write that triggers extra DOM work. */
function setOutputText(output: HTMLOutputElement | null, text: string): void {
  if (output && output.value !== text) {
    output.value = text;
  }
}

/** Changes one diagnostic data attribute only when its serialized value differs. */
function setDataAttribute(element: HTMLElement, name: string, value: string | null): void {
  if (value === null) {
    if (element.dataset[name] !== undefined) {
      delete element.dataset[name];
    }
    return;
  }
  if (element.dataset[name] !== value) {
    element.dataset[name] = value;
  }
}

/** Waits for video dimensions with a bounded failure instead of leaving the UI hanging. */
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
