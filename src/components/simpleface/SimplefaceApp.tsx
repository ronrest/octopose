import { useState } from "react";
import {
  defaultSimplefaceSettings,
  type FrameResolution,
  type SimplefaceSettings,
  simplefaceCaptureResolutionOptions,
  useSimplefaceSession,
} from "./useSimplefaceSession";

/** Renders the standalone webcam, BlazeFace controls, diagnostics, and detection preview. */
export default function SimplefaceApp() {
  const [settings, setSettings] = useState<SimplefaceSettings>(defaultSimplefaceSettings);
  const session = useSimplefaceSession(settings);
  const webcamActive = session.cameraPhase === "on";
  const webcamBusy = session.cameraPhase === "starting";
  const detectionActive = session.detectionPhase === "ready";
  const detectionBusy = session.detectionPhase === "loading";

  /** Replaces one setting while preserving all unrelated controls. */
  const updateSetting = <Key extends keyof SimplefaceSettings>(
    key: Key,
    value: SimplefaceSettings[Key],
  ): void => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  /** Resolves a selected resolution value back to its complete option. */
  const findResolution = (value: string): FrameResolution => {
    const resolution =
      simplefaceCaptureResolutionOptions.find((option) => option.value === value) ??
      simplefaceCaptureResolutionOptions[0];
    if (!resolution) {
      throw new Error("At least one webcam resolution must be configured.");
    }
    return resolution;
  };

  return (
    <main className="facemesh-app simpleface-app">
      <header className="facemesh-header">
        <a className="facemesh-brand" href="/" aria-label="Return to Octopose demonstrations">
          <span className="facemesh-brand-mark" aria-hidden="true">
            O
          </span>
          <span>
            <small>Octopose</small>
            <strong>Simple Face</strong>
          </span>
        </a>
        <p>Fast, private face boxes and six-point feature capture with short-range BlazeFace.</p>
      </header>

      <nav className="facemesh-toolbar" aria-label="Face detection controls">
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
            className={detectionActive ? "is-active" : ""}
            aria-pressed={detectionActive}
            disabled={!webcamActive || !session.rendererReady || detectionBusy}
            onClick={() =>
              detectionActive ? session.stopFaceDetection() : session.startFaceDetection()
            }
          >
            {detectionBusy
              ? "Loading face detection…"
              : detectionActive
                ? "Stop face detection"
                : "Start face detection"}
          </button>
        </div>

        <fieldset className="facemesh-status-badges">
          <legend>Detection status</legend>
          <span className={webcamActive ? "is-active" : ""}>Webcam</span>
          <span className={detectionActive ? "is-active" : ""}>Detection</span>
          <output ref={session.latencyOutputRef} aria-label="Average detection latency">
            Face — ms
          </output>
        </fieldset>
      </nav>

      <div className="facemesh-workspace">
        <aside
          className="facemesh-panel facemesh-settings"
          aria-labelledby="simpleface-settings-heading"
        >
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Performance</p>
            <h2 id="simpleface-settings-heading">Detection settings</h2>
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
                  updateSetting("captureResolution", findResolution(event.target.value))
                }
              >
                {simplefaceCaptureResolutionOptions.map((resolution) => (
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
            <legend>BlazeFace inference</legend>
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
                disabled={detectionActive || detectionBusy}
                onChange={(event) =>
                  updateSetting("delegate", event.target.value === "GPU" ? "GPU" : "CPU")
                }
              >
                <option value="CPU">CPU · recommended</option>
                <option value="GPU">GPU · alternate</option>
              </select>
            </label>
            <p className="facemesh-setting-note">
              Model input: <strong>128 × 128</strong>
            </p>
          </fieldset>

          <details>
            <summary>Detection thresholds</summary>
            <ConfidenceControl
              label="Detection confidence"
              value={settings.minDetectionConfidence}
              disabled={detectionActive || detectionBusy}
              onChange={(value) => updateSetting("minDetectionConfidence", value)}
            />
            <ConfidenceControl
              label="Overlap suppression"
              value={settings.minSuppressionThreshold}
              disabled={detectionActive || detectionBusy}
              onChange={(value) => updateSetting("minSuppressionThreshold", value)}
            />
          </details>
        </aside>

        <section
          className="facemesh-panel facemesh-preview-panel"
          aria-labelledby="simpleface-preview-heading"
        >
          <div className="facemesh-panel-heading facemesh-preview-heading">
            <div>
              <p className="facemesh-eyebrow">Live monitor</p>
              <h2 id="simpleface-preview-heading">Face detection preview</h2>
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
            className="facemesh-stage simpleface-stage"
            data-face-count="0"
            data-webcam={session.cameraPhase}
            data-detection={session.detectionPhase}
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
            <div ref={session.detectionHostRef} className="facemesh-render-host" />
            {!webcamActive && (
              <PreviewMessage
                title={webcamBusy ? "Starting webcam" : "Webcam is off"}
                detail={
                  webcamBusy
                    ? "Waiting for browser permission and camera metadata."
                    : "Start it to preview face detections."
                }
              />
            )}
            {webcamActive && session.detectionPhase === "off" && (
              <PreviewMessage
                title="Face detection is off"
                detail="The local webcam preview is ready."
              />
            )}
            {webcamActive && detectionBusy && (
              <PreviewMessage
                title="Preparing MediaPipe"
                detail="The BlazeFace model is loading in a background worker."
              />
            )}
            {detectionActive && session.faceCount === 0 && (
              <PreviewMessage
                title="Looking for a face"
                detail="Keep a prominently displayed face inside the frame."
              />
            )}
          </div>
        </section>

        <aside
          className="facemesh-panel facemesh-diagnostics"
          aria-labelledby="simpleface-diagnostics-heading"
        >
          <div className="facemesh-panel-heading">
            <p className="facemesh-eyebrow">Runtime</p>
            <h2 id="simpleface-diagnostics-heading">Diagnostics</h2>
          </div>
          <dl>
            <div>
              <dt>Model</dt>
              <dd>BlazeFace short-range</dd>
            </div>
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
              <dd>{session.faceCount === 0 ? "None" : `${session.faceCount} detected`}</dd>
            </div>
            <div>
              <dt>Renderer</dt>
              <dd>{session.rendererReady ? "PixiJS ready" : "Starting…"}</dd>
            </div>
          </dl>

          <section
            className="facemesh-diagnostic-note simpleface-pose-panel"
            aria-labelledby="simpleface-pose-heading"
          >
            <h3 id="simpleface-pose-heading">Approximate head pose</h3>
            <p>
              Center uses screen coordinates from −1 to 1, with right and up positive. For angles,
              keep a neutral expression and face the camera before setting the zero point. The
              largest detected face drives these values.
            </p>
            <button
              type="button"
              disabled={!session.hasHeadPose}
              aria-pressed={session.hasNeutralBaseline}
              onClick={session.setNeutralBaseline}
            >
              {session.hasNeutralBaseline ? "Reset neutral baseline" : "Set neutral baseline"}
            </button>
            <dl className="simpleface-pose-readings">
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

          <div className="facemesh-diagnostic-note simpleface-keypoint-legend">
            <h3>Six detected points</h3>
            <ul>
              <li className="is-left-eye">Left eye</li>
              <li className="is-right-eye">Right eye</li>
              <li className="is-nose-tip">Nose tip</li>
              <li className="is-mouth">Mouth center</li>
              <li className="is-left-tragion">Left tragion</li>
              <li className="is-right-tragion">Right tragion</li>
            </ul>
          </div>
          <div className="facemesh-diagnostic-note">
            <h3>Privacy</h3>
            <p>
              Video frames stay in this browser. The MediaPipe runtime and model are downloaded only
              when detection starts.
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
