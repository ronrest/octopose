import { useState } from "react";
import {
  defaultPoseSettings,
  type FrameResolution,
  type PoseSettings,
  poseCaptureResolutionOptions,
  poseInferenceResolutionOptions,
  usePoseSession,
} from "./usePoseSession";

/** Renders the standalone webcam, Pose Landmarker controls, diagnostics, and skeleton preview. */
export default function PoseApp() {
  const [settings, setSettings] = useState<PoseSettings>(defaultPoseSettings);
  const session = usePoseSession(settings);
  const webcamActive = session.cameraPhase === "on";
  const webcamBusy = session.cameraPhase === "starting";
  const trackingActive = session.trackingPhase === "ready";
  const trackingBusy = session.trackingPhase === "loading";

  /** Replaces one setting while preserving all unrelated controls. */
  const updateSetting = <Key extends keyof PoseSettings>(
    key: Key,
    value: PoseSettings[Key],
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
    <main className="facemesh-app pose-app">
      <header className="facemesh-header">
        <a className="facemesh-brand" href="/" aria-label="Return to Octopose demonstrations">
          <span className="facemesh-brand-mark" aria-hidden="true">
            O
          </span>
          <span>
            <small>Octopose</small>
            <strong>Pose</strong>
          </span>
        </a>
        <p>Private, on-device full-body landmarks from MediaPipe Pose Landmarker Lite.</p>
      </header>

      <nav className="facemesh-toolbar" aria-label="Pose capture controls">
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
              trackingActive ? session.stopPoseTracking() : session.startPoseTracking()
            }
          >
            {trackingBusy
              ? "Loading pose tracking…"
              : trackingActive
                ? "Stop pose tracking"
                : "Start pose tracking"}
          </button>
        </div>

        <fieldset className="facemesh-status-badges">
          <legend>Pose capture status</legend>
          <span className={webcamActive ? "is-active" : ""}>Webcam</span>
          <span className={trackingActive ? "is-active" : ""}>Tracking</span>
          <output ref={session.latencyOutputRef} aria-label="Average pose inference latency">
            Pose — ms
          </output>
        </fieldset>
      </nav>

      <div className="facemesh-workspace">
        <aside className="facemesh-panel facemesh-settings" aria-labelledby="pose-settings-heading">
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Performance</p>
            <h2 id="pose-settings-heading">Pose settings</h2>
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
                    findResolution(poseCaptureResolutionOptions, event.target.value),
                  )
                }
              >
                {poseCaptureResolutionOptions.map((resolution) => (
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
            <legend>Pose inference</legend>
            <label>
              Inference resolution
              <select
                value={settings.inferenceResolution.value}
                onChange={(event) =>
                  updateSetting(
                    "inferenceResolution",
                    findResolution(poseInferenceResolutionOptions, event.target.value),
                  )
                }
              >
                {poseInferenceResolutionOptions.map((resolution) => (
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
            <p className="facemesh-setting-note">
              Model: <strong>Pose Landmarker Lite</strong>
            </p>
          </fieldset>

          <details>
            <summary>Tracking thresholds</summary>
            <ConfidenceControl
              label="Detection confidence"
              value={settings.minPoseDetectionConfidence}
              disabled={trackingActive || trackingBusy}
              onChange={(value) => updateSetting("minPoseDetectionConfidence", value)}
            />
            <ConfidenceControl
              label="Presence confidence"
              value={settings.minPosePresenceConfidence}
              disabled={trackingActive || trackingBusy}
              onChange={(value) => updateSetting("minPosePresenceConfidence", value)}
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
          aria-labelledby="pose-preview-heading"
        >
          <div className="facemesh-panel-heading facemesh-preview-heading">
            <div>
              <p className="facemesh-eyebrow">Live monitor</p>
              <h2 id="pose-preview-heading">Pose landmark preview</h2>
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
            className="facemesh-stage pose-stage"
            data-pose-count="0"
            data-world-landmark-count="0"
            data-segmentation-masks="disabled"
            data-webcam={session.cameraPhase}
            data-tracking={session.trackingPhase}
            data-head-pose={session.hasHeadPose ? "ready" : "unavailable"}
            data-neutral-baseline={session.hasNeutralBaseline ? "set" : "unset"}
          >
            <video
              ref={session.videoRef}
              className={settings.mirrored ? "is-mirrored" : ""}
              muted
              playsInline
              aria-label="Webcam preview"
            />
            <div ref={session.overlayHostRef} className="facemesh-render-host pose-render-host" />
            {!webcamActive && (
              <PreviewMessage
                title={webcamBusy ? "Starting webcam" : "Webcam is off"}
                detail={
                  webcamBusy
                    ? "Waiting for browser permission and camera metadata."
                    : "Start it to preview full-body landmarks."
                }
              />
            )}
            {webcamActive && session.trackingPhase === "off" && (
              <PreviewMessage
                title="Pose tracking is off"
                detail="The local webcam preview is ready."
              />
            )}
            {webcamActive && trackingBusy && (
              <PreviewMessage
                title="Preparing MediaPipe"
                detail="Pose Landmarker Lite is loading in a background worker."
              />
            )}
            {trackingActive && !session.hasPose && (
              <PreviewMessage
                title="Looking for a pose"
                detail="Keep one person's body inside the frame."
              />
            )}
          </div>
        </section>

        <aside
          className="facemesh-panel facemesh-diagnostics"
          aria-labelledby="pose-diagnostics-heading"
        >
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Runtime</p>
            <h2 id="pose-diagnostics-heading">Diagnostics</h2>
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
              <dt>Poses</dt>
              <dd>{session.hasPose ? "1 detected" : "None"}</dd>
            </div>
            <div>
              <dt>Segmentation masks</dt>
              <dd>Disabled</dd>
            </div>
            <div>
              <dt>Renderer</dt>
              <dd>{session.rendererReady ? "PixiJS ready" : "Starting…"}</dd>
            </div>
          </dl>

          <section
            className="facemesh-diagnostic-note pose-head-panel"
            aria-labelledby="pose-head-heading"
          >
            <h3 id="pose-head-heading">Approximate head pose</h3>
            <p>
              Center uses screen coordinates from −1 to 1, with right and up positive. Face the
              camera naturally before setting the angle zero point.
            </p>
            <button
              type="button"
              disabled={!session.hasHeadPose}
              aria-pressed={session.hasNeutralBaseline}
              onClick={session.setNeutralBaseline}
            >
              {session.hasNeutralBaseline ? "Reset neutral baseline" : "Set neutral baseline"}
            </button>
            <dl className="pose-head-readings">
              <div>
                <dt>Head center</dt>
                <dd>
                  <output ref={session.headCenterOutputRef} aria-label="Head center">
                    —
                  </output>
                </dd>
              </div>
              <div>
                <dt>Head roll</dt>
                <dd>
                  <output ref={session.headRollOutputRef} aria-label="Head roll">
                    —
                  </output>
                </dd>
              </div>
              <div>
                <dt>Head yaw</dt>
                <dd>
                  <output ref={session.headYawOutputRef} aria-label="Head yaw">
                    —
                  </output>
                </dd>
              </div>
              <div>
                <dt>Head pitch</dt>
                <dd>
                  <output ref={session.headPitchOutputRef} aria-label="Head pitch">
                    —
                  </output>
                </dd>
              </div>
            </dl>
          </section>

          <div className="facemesh-diagnostic-note pose-landmark-legend">
            <h3>Landmark colors</h3>
            <ul>
              <li className="is-left">Subject left</li>
              <li className="is-right">Subject right</li>
              <li className="is-center">Center</li>
            </ul>
          </div>
          <div className="facemesh-diagnostic-note">
            <h3>Performance tips</h3>
            <p>
              Lower inference resolution and FPS first. Webcam resolution mainly affects preview
              capture quality.
            </p>
          </div>
          <div className="facemesh-diagnostic-note">
            <h3>Privacy</h3>
            <p>
              Frames stay in this browser. The pinned MediaPipe runtime and Lite model download when
              tracking starts.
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
