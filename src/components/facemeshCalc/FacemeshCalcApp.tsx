import { useState } from "react";
import {
  captureResolutionOptions,
  defaultFacemeshCalcSettings,
  type FacemeshCalcSettings,
  type FrameResolution,
  inferenceResolutionOptions,
  useFacemeshCalcSession,
} from "./useFacemeshCalcSession";

interface MetricDefinition {
  label: string;
  maximum: number;
  minimum: number;
  path: string;
}

interface MetricGroup {
  description: string;
  metrics: MetricDefinition[];
  name: string;
}

interface CycleTimingDefinition {
  accessibleLabel: string;
  label: string;
  metric: string;
  title: string;
}

const metricGroups: MetricGroup[] = [
  {
    name: "Eyes",
    description: "Rest-relative aperture/iris-height opening and viewer-relative iris gaze.",
    metrics: [
      { path: "eyes.open.left", label: "Left eye open", minimum: 0, maximum: 3 },
      { path: "eyes.open.right", label: "Right eye open", minimum: 0, maximum: 3 },
      {
        path: "eyes.gaze.horizontal",
        label: "Horizontal gaze",
        minimum: -1,
        maximum: 1,
      },
      { path: "eyes.gaze.vertical", label: "Vertical gaze", minimum: -1, maximum: 1 },
    ],
  },
  {
    name: "Eyebrows",
    description: "Pitch-stable eyebrow lift above the rest pose, in calibrated iris heights.",
    metrics: [
      { path: "eyebrows.open.left", label: "Left brow open", minimum: -3, maximum: 6 },
      { path: "eyebrows.open.right", label: "Right brow open", minimum: -3, maximum: 6 },
    ],
  },
  {
    name: "Mouth",
    description: "Rest-relative width, opening, and an explainable geometric smile likelihood.",
    metrics: [
      { path: "mouth.width", label: "Mouth width", minimum: 0, maximum: 3 },
      { path: "mouth.open", label: "Mouth open", minimum: 0, maximum: 3 },
      { path: "mouth.smiling", label: "Smile likelihood", minimum: 0, maximum: 1 },
    ],
  },
];

const cycleTimingDefinitions: CycleTimingDefinition[] = [
  {
    accessibleLabel: "Complete cycle time",
    label: "Complete cycle",
    metric: "completeCycleMilliseconds",
    title: "From starting one webcam snapshot to starting the next, including pacing.",
  },
  {
    accessibleLabel: "Webcam snapshot time",
    label: "Webcam snapshot",
    metric: "snapshotMilliseconds",
    title: "Resize and prepare the webcam frame as a transferable ImageBitmap.",
  },
  {
    accessibleLabel: "Face model time",
    label: "Face model",
    metric: "modelMilliseconds",
    title: "MediaPipe detectForVideo execution in the Face Landmarker worker.",
  },
  {
    accessibleLabel: "Landmark packing time",
    label: "Landmark packing",
    metric: "landmarkPackingMilliseconds",
    title: "Flatten the model landmarks into a transferable Float32Array.",
  },
  {
    accessibleLabel: "Worker and transfer time",
    label: "Worker / transfer",
    metric: "workerOverheadMilliseconds",
    title: "Dispatch, worker scheduling, result transfer, and main-thread message delivery.",
  },
  {
    accessibleLabel: "Calculated values time",
    label: "Calculations",
    metric: "calculationMilliseconds",
    title: "Derive all nine facial expression values from the raw landmarks.",
  },
  {
    accessibleLabel: "Post-processing time",
    label: "Post-processing",
    metric: "postProcessingMilliseconds",
    title: "Update state, diagnostics, and submit the latest mesh to PixiJS.",
  },
  {
    accessibleLabel: "Next-frame pacing wait time",
    label: "Next-frame / pacing",
    metric: "nextFrameWaitMilliseconds",
    title: "Wait for the next eligible animation frame and fresh webcam timestamp.",
  },
];

/** Renders the independent landmark capture and fast calculated-value workspace. */
export default function FacemeshCalcApp() {
  const [settings, setSettings] = useState<FacemeshCalcSettings>(defaultFacemeshCalcSettings);
  const session = useFacemeshCalcSession(settings);
  const webcamActive = session.cameraPhase === "on";
  const webcamBusy = session.cameraPhase === "starting";
  const trackingActive = session.trackingPhase === "ready";
  const trackingBusy = session.trackingPhase === "loading";

  /** Replaces one setting while preserving every unrelated control. */
  const updateSetting = <Key extends keyof FacemeshCalcSettings>(
    key: Key,
    value: FacemeshCalcSettings[Key],
  ): void => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  /** Resolves a selected resolution value back to its full dimensions. */
  const findResolution = (options: FrameResolution[], value: string): FrameResolution => {
    const resolution = options.find((option) => option.value === value) ?? options[0];
    if (!resolution) {
      throw new Error("At least one frame resolution must be configured.");
    }
    return resolution;
  };

  return (
    <main className="facemesh-app facemesh-calc-app">
      <header className="facemesh-header">
        <a className="facemesh-brand" href="/" aria-label="Return to Octopose demonstrations">
          <span className="facemesh-brand-mark" aria-hidden="true">
            O
          </span>
          <span>
            <small>Octopose</small>
            <strong>Face Mesh Calc</strong>
          </span>
        </a>
        <p>Fast, explainable facial controls derived from one landmark-only face model.</p>
      </header>

      <nav className="facemesh-toolbar" aria-label="Calculated face capture controls">
        <div className="facemesh-toolbar-actions">
          <button
            type="button"
            className={webcamActive ? "is-active" : ""}
            aria-pressed={webcamActive}
            disabled={webcamBusy}
            onClick={() => (webcamActive ? session.stopWebcam() : void session.startWebcam())}
          >
            {webcamBusy ? "Starting webcam…" : webcamActive ? "Stop webcam" : "Start webcam"}
          </button>
          <button
            type="button"
            className={trackingActive ? "is-active" : ""}
            aria-pressed={trackingActive}
            disabled={!webcamActive || !session.rendererReady || trackingBusy}
            onClick={() =>
              trackingActive ? session.stopMotionCapture() : session.startMotionCapture()
            }
          >
            {trackingBusy
              ? "Loading motion capture…"
              : trackingActive
                ? "Stop motion capture"
                : "Start motion capture"}
          </button>
        </div>

        <fieldset className="facemesh-status-badges">
          <legend>Capture status</legend>
          <span className={webcamActive ? "is-active" : ""}>Webcam</span>
          <span className={trackingActive ? "is-active" : ""}>Tracking</span>
          <span className={session.baselineReady ? "is-active" : ""}>Baseline</span>
          <output ref={session.latencyOutputRef} aria-label="Average inference latency">
            Face — ms
          </output>
        </fieldset>
      </nav>

      <div className="facemesh-workspace facemesh-calc-capture-workspace">
        <aside
          className="facemesh-panel facemesh-settings"
          aria-labelledby="capture-settings-heading"
        >
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Performance</p>
            <h2 id="capture-settings-heading">Capture settings</h2>
          </div>

          <fieldset>
            <legend>Webcam input</legend>
            <label>
              Camera
              <select
                value={settings.deviceId}
                disabled={webcamActive || webcamBusy}
                onChange={(event) => updateSetting("deviceId", event.target.value)}
              >
                <option value="">System default</option>
                {session.cameraDevices.map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Webcam resolution
              <select
                value={settings.captureResolution.value}
                disabled={webcamActive || webcamBusy}
                onChange={(event) =>
                  updateSetting(
                    "captureResolution",
                    findResolution(captureResolutionOptions, event.target.value),
                  )
                }
              >
                {captureResolutionOptions.map((resolution) => (
                  <option key={resolution.value} value={resolution.value}>
                    {resolution.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="facemesh-setting-note">
              Actual stream: <strong>{session.actualCaptureSize}</strong>
            </p>
          </fieldset>

          <fieldset>
            <legend>Inference</legend>
            <label>
              Inference resolution
              <select
                value={settings.inferenceResolution.value}
                onChange={(event) =>
                  updateSetting(
                    "inferenceResolution",
                    findResolution(inferenceResolutionOptions, event.target.value),
                  )
                }
              >
                {inferenceResolutionOptions.map((resolution) => (
                  <option key={resolution.value} value={resolution.value}>
                    {resolution.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Target inference rate
              <select
                value={settings.inferenceFramesPerSecond}
                onChange={(event) =>
                  updateSetting("inferenceFramesPerSecond", Number(event.target.value))
                }
              >
                <option value={10}>10 FPS · coolest</option>
                <option value={15}>15 FPS · efficient</option>
                <option value={24}>24 FPS · balanced</option>
                <option value={30}>30 FPS · smoothest</option>
              </select>
            </label>
            <label>
              Compute delegate
              <select
                value={settings.delegate}
                disabled={trackingActive || trackingBusy}
                onChange={(event) =>
                  updateSetting("delegate", event.target.value === "CPU" ? "CPU" : "GPU")
                }
              >
                <option value="GPU">GPU · recommended</option>
                <option value="CPU">CPU · compatibility</option>
              </select>
            </label>
          </fieldset>

          <details>
            <summary>Tracking thresholds</summary>
            <ConfidenceControl
              label="Detection confidence"
              value={settings.minFaceDetectionConfidence}
              disabled={trackingActive || trackingBusy}
              onChange={(value) => updateSetting("minFaceDetectionConfidence", value)}
            />
            <ConfidenceControl
              label="Presence confidence"
              value={settings.minFacePresenceConfidence}
              disabled={trackingActive || trackingBusy}
              onChange={(value) => updateSetting("minFacePresenceConfidence", value)}
            />
            <ConfidenceControl
              label="Tracking confidence"
              value={settings.minTrackingConfidence}
              disabled={trackingActive || trackingBusy}
              onChange={(value) => updateSetting("minTrackingConfidence", value)}
            />
          </details>
        </aside>

        <section
          className="facemesh-panel facemesh-preview-panel"
          aria-labelledby="preview-heading"
        >
          <div className="facemesh-panel-heading facemesh-preview-heading">
            <div>
              <p className="facemesh-eyebrow">Live monitor</p>
              <h2 id="preview-heading">Calculated landmark preview</h2>
            </div>
            <label className="facemesh-mirror-control">
              <input
                type="checkbox"
                checked={settings.mirrored}
                onChange={(event) => updateSetting("mirrored", event.target.checked)}
              />
              Mirrored
            </label>
          </div>

          <div
            ref={session.previewHostRef}
            className="facemesh-stage"
            data-face-count="0"
            data-webcam={session.cameraPhase}
            data-tracking={session.trackingPhase}
          >
            <video
              ref={session.videoRef}
              className={settings.mirrored ? "is-mirrored" : ""}
              muted
              playsInline
              aria-label="Webcam preview"
            />
            <div ref={session.meshHostRef} className="facemesh-render-host" />
            {!webcamActive && (
              <PreviewMessage
                title={webcamBusy ? "Starting webcam" : "Webcam is off"}
                detail={
                  webcamBusy
                    ? "Waiting for browser permission and camera metadata."
                    : "Start it to derive fast facial controls."
                }
              />
            )}
            {webcamActive && session.trackingPhase === "off" && (
              <PreviewMessage
                title="Motion capture is off"
                detail="The local webcam preview is ready."
              />
            )}
            {webcamActive && trackingBusy && (
              <PreviewMessage
                title="Preparing MediaPipe"
                detail="The landmark-only model is loading in this page's worker."
              />
            )}
            {trackingActive && !session.hasFace && (
              <PreviewMessage title="Looking for a face" detail="Keep one face inside the frame." />
            )}
          </div>
        </section>

        <aside
          className="facemesh-panel facemesh-diagnostics"
          aria-labelledby="diagnostics-heading"
        >
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Runtime</p>
            <h2 id="diagnostics-heading">Diagnostics</h2>
          </div>
          <dl>
            <div>
              <dt>Inference thread</dt>
              <dd>Dedicated page worker</dd>
            </div>
            <div>
              <dt>Calculation thread</dt>
              <dd>Immediate inline calculation</dd>
            </div>
            <div>
              <dt>Queued frames</dt>
              <dd>Maximum one</dd>
            </div>
            <div>
              <dt>Faces</dt>
              <dd>{session.hasFace ? "1 detected" : "None"}</dd>
            </div>
            <div>
              <dt>Model outputs</dt>
              <dd>Landmarks only</dd>
            </div>
            <div>
              <dt>Renderer</dt>
              <dd>{session.rendererReady ? "PixiJS ready" : "Starting…"}</dd>
            </div>
          </dl>

          <section
            ref={session.timingMetricsHostRef}
            className="facemesh-cycle-timing"
            aria-labelledby="pipeline-timing-heading"
            data-cycle-sample-count="0"
          >
            <header>
              <h3 id="pipeline-timing-heading">Pipeline timing</h3>
              <p>Rolling one-second averages. Complete cycle is snapshot-to-next-snapshot.</p>
            </header>
            <dl>
              {cycleTimingDefinitions.map((timing) => (
                <div key={timing.metric} title={timing.title}>
                  <dt>{timing.label}</dt>
                  <dd>
                    <output aria-label={timing.accessibleLabel} data-cycle-timing={timing.metric}>
                      —
                    </output>
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="facemesh-diagnostic-note">
            <h3>Fast by design</h3>
            <p>
              Nine fixed-cost values calculate for every raw landmark result without a second worker
              round trip. The visual values refresh at a paint-friendly rate.
            </p>
          </div>
          <div className="facemesh-diagnostic-note">
            <h3>Privacy</h3>
            <p>
              Video frames stay in this browser. The MediaPipe runtime and face model are downloaded
              when tracking starts.
            </p>
          </div>
        </aside>
      </div>

      <section
        ref={session.calculatedValuesHostRef}
        className="facemesh-calc-dashboard"
        aria-labelledby="calculated-values-heading"
        data-baseline-ready="false"
        data-has-values="false"
      >
        <header className="facemesh-calc-dashboard-header">
          <div>
            <p className="facemesh-eyebrow">Landmark heuristics</p>
            <h2 id="calculated-values-heading">Calculated face values</h2>
            <output data-calculation-summary>Capture a rest pose to begin</output>
          </div>
          <div className="facemesh-calc-calibration">
            <p>
              Hold a relaxed, forward-facing expression. The snapshot sets neutral scale and
              offsets.
            </p>
            <button
              type="button"
              disabled={!trackingActive || !session.hasFace}
              onClick={session.captureRestBaseline}
            >
              {session.baselineReady ? "Retake rest pose" : "Capture rest pose"}
            </button>
          </div>
        </header>

        <div className="facemesh-calc-groups">
          {metricGroups.map((group) => (
            <article className="facemesh-calc-group" key={group.name}>
              <header>
                <h3>{group.name}</h3>
                <p>{group.description}</p>
              </header>
              <ul>
                {group.metrics.map((metric) => (
                  <CalculatedReading key={metric.path} {...metric} />
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <footer className="facemesh-footer">
        <p role="status">{session.status}</p>
        {session.error && <p role="alert">{session.error}</p>}
      </footer>
    </main>
  );
}

/** Displays a non-interactive status message over the preview surface. */
function PreviewMessage({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="facemesh-preview-message">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

/** Renders one stable metric row that the capture hook updates in place. */
function CalculatedReading({ label, maximum, minimum, path }: MetricDefinition) {
  return (
    <li className="facemesh-calc-reading" data-calculated-path={path}>
      <span>{label}</span>
      <meter aria-label={`${label} level`} min={minimum} max={maximum} value={minimum} />
      <output aria-label={`${label} value`}>—</output>
    </li>
  );
}

/** Renders one numeric confidence threshold with a synchronized readable value. */
function ConfidenceControl({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="facemesh-range-control">
      <span>
        {label} <output>{value.toFixed(2)}</output>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
