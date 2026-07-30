import { useState } from "react";
import {
  captureResolutionOptions,
  defaultFacemeshSettings,
  type FacemeshSettings,
  type FrameResolution,
  inferenceResolutionOptions,
  useFacemeshSession,
} from "./useFacemeshSession";

/** Renders the standalone webcam, inference, diagnostics, and landmark-preview workspace. */
export default function FacemeshApp() {
  const [settings, setSettings] = useState<FacemeshSettings>(defaultFacemeshSettings);
  const session = useFacemeshSession(settings);
  const webcamActive = session.cameraPhase === "on";
  const webcamBusy = session.cameraPhase === "starting";
  const trackingActive = session.trackingPhase === "ready";
  const trackingBusy = session.trackingPhase === "loading";

  /** Replaces one setting while preserving all unrelated controls. */
  const updateSetting = <Key extends keyof FacemeshSettings>(
    key: Key,
    value: FacemeshSettings[Key],
  ): void => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  /** Resolves a selected resolution value back to its complete option. */
  const findResolution = (options: FrameResolution[], value: string): FrameResolution => {
    const resolution = options.find((option) => option.value === value) ?? options[0];
    if (!resolution) {
      throw new Error("At least one frame resolution must be configured.");
    }
    return resolution;
  };

  return (
    <main className="facemesh-app">
      <header className="facemesh-header">
        <a className="facemesh-brand" href="/" aria-label="Return to Octopose demonstrations">
          <span className="facemesh-brand-mark" aria-hidden="true">
            O
          </span>
          <span>
            <small>Octopose</small>
            <strong>Face Mesh</strong>
          </span>
        </a>
        <p>Private, on-device landmark capture for testing expressions and head motion.</p>
      </header>

      <nav className="facemesh-toolbar" aria-label="Face capture controls">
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
          <output ref={session.latencyOutputRef} aria-label="Average inference latency">
            Face — ms
          </output>
        </fieldset>
      </nav>

      <div className="facemesh-workspace">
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
              <h2 id="preview-heading">Landmark preview</h2>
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
                    : "Start it to preview captured landmarks."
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
                detail="The model is loading in a background worker."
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
              <dd>Dedicated worker</dd>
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
              <dt>Renderer</dt>
              <dd>{session.rendererReady ? "PixiJS ready" : "Starting…"}</dd>
            </div>
          </dl>

          <div className="facemesh-diagnostic-note">
            <h3>Performance tips</h3>
            <p>
              Lower inference resolution and FPS first. Lower webcam resolution only if preview
              capture is also costly.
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

/** Renders one numeric threshold with a synchronized readable value. */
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
