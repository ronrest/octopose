import { Application, Container, Graphics, Mesh, MeshGeometry, Sprite, Texture } from "pixi.js";
import { POSE_LANDMARK_VALUE_COUNT } from "../pose/poseLandmarkerMessages";
import type { HeadPoseMetrics } from "../simpleface/headPoseMetrics";
import {
  buildPoseLineTopology,
  type PoseLineTopology,
  type PoseProjection,
  projectPoseLandmark,
  writePoseLinePositions,
} from "./poseGeometry";

interface PoseLineRuntime {
  geometry: MeshGeometry;
  mesh: Mesh;
  topology: PoseLineTopology;
}

interface PoseFrame {
  headPose: HeadPoseMetrics | null;
  landmarks: Float32Array;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
}

interface HeadPoseWidgetRuntime {
  container: Container;
  head: Container;
  horizontalGuide: Sprite;
  noseMarker: Graphics;
  outline: Graphics;
  verticalGuide: Sprite;
}

const poseLandmarkCount = 33;
const leftLandmarkIndices = new Set([1, 2, 3, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
const rightLandmarkIndices = new Set([4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);

/** Owns the demand-rendered Pixi skeleton overlay used only by the Pose endpoint. */
export class PixiPoseRenderer {
  private application: Application | null = null;
  private destroyed = false;
  private headPoseWidget: HeadPoseWidgetRuntime | null = null;
  private latestFrame: PoseFrame | null = null;
  private lineRuntime: PoseLineRuntime | null = null;
  private readonly markers: Graphics[] = [];
  private resizeObserver: ResizeObserver | null = null;

  /** Initializes a transparent Pixi surface and stable landmark markers. */
  public async mount(host: HTMLElement): Promise<void> {
    const application = new Application();
    await application.init({
      resizeTo: host,
      backgroundAlpha: 0,
      antialias: true,
      preference: "webgl",
      powerPreference: "high-performance",
      autoDensity: true,
      autoStart: false,
      resolution: Math.min(window.devicePixelRatio || 1, 1.5),
      eventFeatures: {
        move: false,
        globalMove: false,
        click: false,
        wheel: false,
      },
    });

    if (this.destroyed) {
      application.destroy({ removeView: true, releaseGlobalResources: true });
      return;
    }

    this.application = application;
    application.stage.sortableChildren = true;
    application.canvas.className = "pose-pixi-canvas";
    application.canvas.setAttribute("aria-hidden", "true");
    host.append(application.canvas);

    for (let index = 0; index < poseLandmarkCount; index += 1) {
      const marker = createLandmarkMarker(index);
      application.stage.addChild(marker);
      this.markers.push(marker);
    }
    this.headPoseWidget = createHeadPoseWidget();
    application.stage.addChild(this.headPoseWidget.container);
    this.layoutHeadPoseWidget();

    this.resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry || this.destroyed || this.application !== application) {
        return;
      }
      const width = Math.max(Math.round(entry.contentRect.width), 1);
      const height = Math.max(Math.round(entry.contentRect.height), 1);
      if (application.screen.width !== width || application.screen.height !== height) {
        application.renderer.resize(width, height);
        this.layoutHeadPoseWidget();
        this.renderLatestFrame();
      }
    });
    this.resizeObserver.observe(host);
    application.render();
  }

  /** Creates the stable line mesh from MediaPipe's canonical pose connections. */
  public setConnections(connectionPairs: Uint16Array): void {
    this.destroyLineRuntime();
    const application = this.application;
    if (!application) {
      return;
    }

    const topology = buildPoseLineTopology(connectionPairs);
    const geometry = new MeshGeometry({
      positions: topology.positions,
      uvs: topology.uvs,
      indices: topology.indices,
      topology: "triangle-list",
    });
    const mesh = new Mesh({ geometry, texture: Texture.WHITE, roundPixels: false });
    mesh.tint = 0xe5eee8;
    mesh.alpha = 0.82;
    mesh.visible = false;
    application.stage.addChildAt(mesh, 0);
    this.lineRuntime = { geometry, mesh, topology };
    application.render();
  }

  /** Uploads one normalized pose result without creating Pixi objects or React state. */
  public update(frame: PoseFrame): void {
    this.latestFrame = frame;
    this.renderLatestFrame();
  }

  /** Reprojects the cached pose as soon as mirror mode changes. */
  public setMirrored(mirrored: boolean): void {
    if (!this.latestFrame) {
      return;
    }
    this.latestFrame = { ...this.latestFrame, mirrored };
    this.renderLatestFrame();
  }

  /** Replaces the calibrated head pose shown by the cached frame after neutralization. */
  public setHeadPose(headPose: HeadPoseMetrics | null): void {
    if (!this.latestFrame) {
      return;
    }
    this.latestFrame = { ...this.latestFrame, headPose };
    this.renderLatestFrame();
  }

  /** Hides the skeleton while keeping every allocated display object available for reuse. */
  public clear(): void {
    this.latestFrame = null;
    if (this.lineRuntime) {
      this.lineRuntime.mesh.visible = false;
    }
    for (const marker of this.markers) {
      marker.visible = false;
    }
    if (this.headPoseWidget) {
      this.headPoseWidget.container.visible = false;
    }
    if (this.application) {
      this.application.canvas.dataset.poseVisualizer = "hidden";
      delete this.application.canvas.dataset.poseRoll;
      delete this.application.canvas.dataset.poseYaw;
      delete this.application.canvas.dataset.posePitch;
      delete this.application.canvas.dataset.posePitchGuideOffset;
      delete this.application.canvas.dataset.posePitchGuideWidth;
    }
    this.application?.render();
  }

  /** Releases the isolated renderer, observer, scene nodes, and GPU buffers. */
  public destroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.destroyLineRuntime();
    this.application?.destroy(
      { removeView: true, releaseGlobalResources: true },
      { children: true },
    );
    this.application = null;
    this.headPoseWidget = null;
    this.markers.length = 0;
  }

  /** Projects and uploads the latest skeleton at the current host dimensions. */
  private renderLatestFrame(): void {
    const application = this.application;
    const frame = this.latestFrame;
    if (!application || !frame) {
      return;
    }

    const projection: PoseProjection = {
      width: application.screen.width,
      height: application.screen.height,
      videoWidth: frame.videoWidth,
      videoHeight: frame.videoHeight,
      mirrored: frame.mirrored,
    };
    const lineRuntime = this.lineRuntime;
    if (lineRuntime) {
      writePoseLinePositions({
        landmarks: frame.landmarks,
        projection,
        target: lineRuntime.geometry.positions,
        topology: lineRuntime.topology,
      });
      lineRuntime.geometry.getAttribute("aPosition").buffer.update();
      lineRuntime.mesh.visible = true;
    }

    const receivedLandmarkCount = Math.floor(frame.landmarks.length / POSE_LANDMARK_VALUE_COUNT);
    for (let index = 0; index < this.markers.length; index += 1) {
      const marker = this.markers[index];
      if (!marker || index >= receivedLandmarkCount) {
        if (marker) {
          marker.visible = false;
        }
        continue;
      }
      const projected = projectPoseLandmark({
        landmarkIndex: index,
        landmarks: frame.landmarks,
        projection,
      });
      marker.position.set(projected.x, projected.y);
      marker.alpha = Math.min(Math.max(0.3 + projected.visibility * 0.7, 0.3), 1);
      marker.visible = projected.visibility >= 0.05;
    }
    this.updateHeadPoseWidget(frame.headPose, frame.mirrored);
    application.render();
  }

  /** Positions the fixed-size orientation widget inside the lower-left stage corner. */
  private layoutHeadPoseWidget(): void {
    const application = this.application;
    const widget = this.headPoseWidget;
    if (!application || !widget) {
      return;
    }
    widget.container.position.set(
      Math.min(58, application.screen.width / 2),
      Math.max(application.screen.height - 58, application.screen.height / 2),
    );
  }

  /** Moves stable guide sprites to visualize calibrated roll, yaw, and pitch. */
  private updateHeadPoseWidget(headPose: HeadPoseMetrics | null, mirrored: boolean): void {
    const application = this.application;
    const widget = this.headPoseWidget;
    if (!application || !widget) {
      return;
    }
    widget.container.visible = Boolean(headPose);
    application.canvas.dataset.poseVisualizer = headPose ? "visible" : "hidden";
    if (!headPose) {
      delete application.canvas.dataset.poseRoll;
      delete application.canvas.dataset.poseYaw;
      delete application.canvas.dataset.posePitch;
      delete application.canvas.dataset.posePitchGuideOffset;
      delete application.canvas.dataset.posePitchGuideWidth;
      return;
    }

    const previewRollDegrees = mirrored ? -headPose.rollDegrees : headPose.rollDegrees;
    const previewYawDegrees = mirrored ? -headPose.yawDegrees : headPose.yawDegrees;
    const yawRadians = (previewYawDegrees * Math.PI) / 180;
    const normalizedPitch = clamp(headPose.pitchDegrees / 60, -1, 1);
    const pitchVisualAmount = Math.sign(normalizedPitch) * Math.sqrt(Math.abs(normalizedPitch));
    const pitchMagnitude = Math.abs(pitchVisualAmount);
    const pitchGuideOffset = -pitchVisualAmount * 20;
    const pitchGuideWidth = 34 * (1 - pitchMagnitude * 0.45);
    widget.head.rotation = (previewRollDegrees * Math.PI) / 180;
    widget.verticalGuide.x = Math.sin(yawRadians) * 11;
    widget.horizontalGuide.y = pitchGuideOffset;
    widget.horizontalGuide.setSize(pitchGuideWidth, 1.5);
    widget.noseMarker.position.set(Math.sin(yawRadians) * 15, -pitchVisualAmount * 24);
    widget.outline.scale.y = 1 - pitchMagnitude * 0.15;
    application.canvas.dataset.poseRoll = headPose.rollDegrees.toFixed(2);
    application.canvas.dataset.poseYaw = headPose.yawDegrees.toFixed(2);
    application.canvas.dataset.posePitch = headPose.pitchDegrees.toFixed(2);
    application.canvas.dataset.posePitchGuideOffset = pitchGuideOffset.toFixed(2);
    application.canvas.dataset.posePitchGuideWidth = pitchGuideWidth.toFixed(2);
  }

  /** Removes the line mesh before rebuilding or destroying the application. */
  private destroyLineRuntime(): void {
    const runtime = this.lineRuntime;
    if (!runtime) {
      return;
    }
    runtime.mesh.removeFromParent();
    runtime.mesh.destroy();
    runtime.geometry.destroy();
    this.lineRuntime = null;
  }
}

/** Builds a stable, transform-only wireframe head widget for the lower-left preview corner. */
function createHeadPoseWidget(): HeadPoseWidgetRuntime {
  const container = new Container({
    label: "pose-head-orientation-widget",
    visible: false,
    zIndex: 100,
  });
  const plate = new Graphics()
    .roundRect(-44, -44, 88, 88, 12)
    .fill({ color: 0x07100b, alpha: 0.82 })
    .stroke({ color: 0x62d8ff, alpha: 0.3, width: 1 });
  const head = new Container({ label: "pose-head-orientation" });
  const outline = new Graphics()
    .ellipse(0, 0, 22, 28)
    .fill({ color: 0x62d8ff, alpha: 0.05 })
    .stroke({ color: 0xd8f5ff, alpha: 0.9, width: 1.5 });
  const verticalGuide = new Sprite(Texture.WHITE);
  verticalGuide.anchor.set(0.5);
  verticalGuide.tint = 0x69f68a;
  verticalGuide.alpha = 0.72;
  verticalGuide.setSize(1.5, 42);
  const horizontalGuide = new Sprite(Texture.WHITE);
  horizontalGuide.anchor.set(0.5);
  horizontalGuide.tint = 0xffc857;
  horizontalGuide.alpha = 0.72;
  horizontalGuide.setSize(34, 1.5);
  const noseMarker = new Graphics()
    .circle(0, 0, 4)
    .fill(0x62d8ff)
    .circle(0, 0, 4)
    .stroke({ color: 0x142019, width: 1 });
  head.addChild(outline, verticalGuide, horizontalGuide, noseMarker);
  container.addChild(plate, head);
  return { container, head, horizontalGuide, noseMarker, outline, verticalGuide };
}

/** Builds one stable colored circle for a semantic left, right, or center landmark. */
function createLandmarkMarker(index: number): Graphics {
  const marker = new Graphics()
    .circle(0, 0, 4.2)
    .fill({ color: 0xffffff, alpha: 1 })
    .stroke({ color: 0x07100b, width: 1.2 });
  marker.tint = leftLandmarkIndices.has(index)
    ? 0x69f68a
    : rightLandmarkIndices.has(index)
      ? 0xff6b6b
      : 0xffc857;
  marker.visible = false;
  return marker;
}

/** Bounds one pose-widget value to a closed interval. */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
