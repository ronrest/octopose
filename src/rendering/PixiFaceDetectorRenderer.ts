import { Application, Container, Graphics, GraphicsContext, Sprite, Texture } from "pixi.js";
import {
  FACE_DETECTION_FLOATS_PER_FACE,
  FACE_DETECTOR_KEYPOINT_COUNT,
  type FaceDetectorKeypointName,
} from "../simpleface/faceDetectorMessages";
import type { HeadPoseMetrics } from "../simpleface/headPoseMetrics";
import {
  type FaceDetectionProjection,
  projectFacePoint,
  projectFaceRectangle,
} from "./faceDetectionProjection";

interface FaceDetectionFrame {
  detections: Float32Array;
  headPose: HeadPoseMetrics | null;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
}

interface FaceDetectionRuntime {
  boxSides: [Sprite, Sprite, Sprite, Sprite];
  container: Container;
  keypoints: Graphics[];
}

interface PoseWidgetRuntime {
  container: Container;
  head: Container;
  horizontalGuide: Sprite;
  noseMarker: Graphics;
  outline: Graphics;
  verticalGuide: Sprite;
}

const keypointColors: Record<FaceDetectorKeypointName, number> = {
  leftEye: 0x69f68a,
  rightEye: 0xff6b6b,
  noseTip: 0x62d8ff,
  mouth: 0xffc857,
  leftTragion: 0xb5d457,
  rightTragion: 0xea78ff,
};

const keypointColorList = Object.values(keypointColors);
const boxThickness = 2;

/** Owns the independent, demand-rendered Pixi overlay for flat face detections. */
export class PixiFaceDetectorRenderer {
  private application: Application | null = null;
  private destroyed = false;
  private latestFrame: FaceDetectionFrame | null = null;
  private markerContext: GraphicsContext | null = null;
  private poseWidget: PoseWidgetRuntime | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private runtimes: FaceDetectionRuntime[] = [];

  /** Initializes a transparent Pixi surface over the contained webcam video. */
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
    this.markerContext = new GraphicsContext()
      .circle(0, 0, 5)
      .fill(0xffffff)
      .circle(0, 0, 5)
      .stroke({ color: 0x142019, width: 1.5 });
    application.stage.sortableChildren = true;
    this.poseWidget = createPoseWidget();
    application.stage.addChild(this.poseWidget.container);
    this.layoutPoseWidget();
    application.canvas.className = "simpleface-pixi-canvas";
    application.canvas.setAttribute("aria-hidden", "true");
    host.append(application.canvas);

    this.resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry || this.destroyed || this.application !== application) {
        return;
      }
      const width = Math.max(Math.round(entry.contentRect.width), 1);
      const height = Math.max(Math.round(entry.contentRect.height), 1);
      if (application.screen.width !== width || application.screen.height !== height) {
        application.renderer.resize(width, height);
        this.layoutPoseWidget();
        this.renderLatestFrame();
      }
    });
    this.resizeObserver.observe(host);
    application.render();
  }

  /** Uploads one detection result into stable boxes and marker scene objects. */
  public update(frame: FaceDetectionFrame): void {
    this.latestFrame = frame;
    this.renderLatestFrame();
  }

  /** Reprojects the cached detections after the user changes mirroring. */
  public setMirrored(mirrored: boolean): void {
    if (!this.latestFrame) {
      return;
    }
    this.latestFrame = { ...this.latestFrame, mirrored };
    this.renderLatestFrame();
  }

  /** Replaces the calibrated pose shown by the cached frame, such as immediately after neutralizing. */
  public setHeadPose(headPose: HeadPoseMetrics | null): void {
    if (!this.latestFrame) {
      return;
    }
    this.latestFrame = { ...this.latestFrame, headPose };
    this.renderLatestFrame();
  }

  /** Hides every overlay while retaining allocated scene objects for the next result. */
  public clear(): void {
    this.latestFrame = null;
    for (const runtime of this.runtimes) {
      runtime.container.visible = false;
    }
    if (this.poseWidget) {
      this.poseWidget.container.visible = false;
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

  /** Releases the observer, scene objects, shared graphics context, and Pixi application. */
  public destroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const runtime of this.runtimes) {
      runtime.container.destroy({ children: true });
    }
    this.runtimes = [];
    this.poseWidget = null;
    this.markerContext?.destroy();
    this.markerContext = null;
    this.application?.destroy(
      { removeView: true, releaseGlobalResources: true },
      { children: true },
    );
    this.application = null;
  }

  /** Reprojects the latest worker buffer into the current contained video viewport. */
  private renderLatestFrame(): void {
    const application = this.application;
    const frame = this.latestFrame;
    if (!application || !frame) {
      return;
    }

    const faceCount = Math.floor(frame.detections.length / FACE_DETECTION_FLOATS_PER_FACE);
    this.ensureRuntimeCount(faceCount);
    const projection: FaceDetectionProjection = {
      width: application.screen.width,
      height: application.screen.height,
      videoWidth: frame.videoWidth,
      videoHeight: frame.videoHeight,
      mirrored: frame.mirrored,
    };

    for (let faceIndex = 0; faceIndex < this.runtimes.length; faceIndex += 1) {
      const runtime = this.runtimes[faceIndex];
      if (!runtime) {
        continue;
      }
      runtime.container.visible = faceIndex < faceCount;
      if (faceIndex >= faceCount) {
        continue;
      }
      this.updateRuntime({
        detectionOffset: faceIndex * FACE_DETECTION_FLOATS_PER_FACE,
        detections: frame.detections,
        projection,
        runtime,
      });
    }
    this.updatePoseWidget(frame.headPose, frame.mirrored);
    application.render();
  }

  /** Creates detection overlays only when a result exceeds the previous maximum face count. */
  private ensureRuntimeCount(faceCount: number): void {
    const application = this.application;
    const markerContext = this.markerContext;
    if (!application || !markerContext) {
      return;
    }

    while (this.runtimes.length < faceCount) {
      const container = new Container({ visible: false });
      const boxSides: [Sprite, Sprite, Sprite, Sprite] = [
        new Sprite(Texture.WHITE),
        new Sprite(Texture.WHITE),
        new Sprite(Texture.WHITE),
        new Sprite(Texture.WHITE),
      ];
      for (const side of boxSides) {
        side.tint = 0x69f68a;
        side.alpha = 0.92;
      }
      const keypoints = Array.from({ length: FACE_DETECTOR_KEYPOINT_COUNT }, (_, index) => {
        const marker = new Graphics({ context: markerContext });
        marker.tint = keypointColorList[index] ?? 0xffffff;
        return marker;
      });
      container.addChild(...boxSides, ...keypoints);
      application.stage.addChild(container);
      this.runtimes.push({ boxSides, container, keypoints });
    }
  }

  /** Positions the fixed-size pose widget inside the lower-left stage corner. */
  private layoutPoseWidget(): void {
    const application = this.application;
    const poseWidget = this.poseWidget;
    if (!application || !poseWidget) {
      return;
    }
    poseWidget.container.position.set(
      Math.min(58, application.screen.width / 2),
      Math.max(application.screen.height - 58, application.screen.height / 2),
    );
  }

  /** Moves stable guide sprites to visualize calibrated roll, yaw, and pitch. */
  private updatePoseWidget(headPose: HeadPoseMetrics | null, mirrored: boolean): void {
    const application = this.application;
    const poseWidget = this.poseWidget;
    if (!application || !poseWidget) {
      return;
    }
    poseWidget.container.visible = Boolean(headPose);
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
    // Pitch estimates spend most of their time near neutral. A signed square-root curve gives those
    // useful small angles visible travel while retaining direction and headroom up to the ±60° clamp.
    const pitchVisualAmount = Math.sign(normalizedPitch) * Math.sqrt(Math.abs(normalizedPitch));
    const pitchMagnitude = Math.abs(pitchVisualAmount);
    const pitchGuideOffset = -pitchVisualAmount * 20;
    const pitchGuideWidth = 34 * (1 - pitchMagnitude * 0.45);
    poseWidget.head.rotation = (previewRollDegrees * Math.PI) / 180;
    poseWidget.verticalGuide.x = Math.sin(yawRadians) * 11;
    poseWidget.horizontalGuide.y = pitchGuideOffset;
    poseWidget.horizontalGuide.setSize(pitchGuideWidth, 1.5);
    poseWidget.noseMarker.position.set(Math.sin(yawRadians) * 15, -pitchVisualAmount * 24);
    poseWidget.outline.scale.y = 1 - pitchMagnitude * 0.15;
    application.canvas.dataset.poseRoll = headPose.rollDegrees.toFixed(2);
    application.canvas.dataset.poseYaw = headPose.yawDegrees.toFixed(2);
    application.canvas.dataset.posePitch = headPose.pitchDegrees.toFixed(2);
    application.canvas.dataset.posePitchGuideOffset = pitchGuideOffset.toFixed(2);
    application.canvas.dataset.posePitchGuideWidth = pitchGuideWidth.toFixed(2);
  }

  /** Updates one face's four box sides and six semantic marker positions. */
  private updateRuntime({
    detectionOffset,
    detections,
    projection,
    runtime,
  }: {
    detectionOffset: number;
    detections: Float32Array;
    projection: FaceDetectionProjection;
    runtime: FaceDetectionRuntime;
  }): void {
    const rectangle = projectFaceRectangle({
      normalizedX: detections[detectionOffset] ?? 0,
      normalizedY: detections[detectionOffset + 1] ?? 0,
      normalizedWidth: detections[detectionOffset + 2] ?? 0,
      normalizedHeight: detections[detectionOffset + 3] ?? 0,
      projection,
    });
    const [top, bottom, left, right] = runtime.boxSides;
    setBoxSide({
      side: top,
      x: rectangle.x,
      y: rectangle.y,
      width: rectangle.width,
      height: boxThickness,
    });
    setBoxSide({
      side: bottom,
      x: rectangle.x,
      y: rectangle.y + rectangle.height - boxThickness,
      width: rectangle.width,
      height: boxThickness,
    });
    setBoxSide({
      side: left,
      x: rectangle.x,
      y: rectangle.y,
      width: boxThickness,
      height: rectangle.height,
    });
    setBoxSide({
      side: right,
      x: rectangle.x + rectangle.width - boxThickness,
      y: rectangle.y,
      width: boxThickness,
      height: rectangle.height,
    });

    for (let keypointIndex = 0; keypointIndex < runtime.keypoints.length; keypointIndex += 1) {
      const marker = runtime.keypoints[keypointIndex];
      if (!marker) {
        continue;
      }
      const keypointOffset = detectionOffset + 6 + keypointIndex * 2;
      const point = projectFacePoint({
        normalizedX: detections[keypointOffset] ?? 0,
        normalizedY: detections[keypointOffset + 1] ?? 0,
        projection,
      });
      marker.position.set(point.x, point.y);
    }
  }
}

/** Builds a stable, transform-only wireframe head widget for the lower-left preview corner. */
function createPoseWidget(): PoseWidgetRuntime {
  const container = new Container({
    label: "head-pose-widget",
    visible: false,
    zIndex: 100,
  });
  const plate = new Graphics()
    .roundRect(-44, -44, 88, 88, 12)
    .fill({ color: 0x07100b, alpha: 0.82 })
    .stroke({ color: 0x69f68a, alpha: 0.3, width: 1 });
  const head = new Container({ label: "head-pose-orientation" });
  const outline = new Graphics()
    .ellipse(0, 0, 22, 28)
    .fill({ color: 0x69f68a, alpha: 0.05 })
    .stroke({ color: 0xd7f5dd, alpha: 0.9, width: 1.5 });
  const verticalGuide = new Sprite(Texture.WHITE);
  verticalGuide.anchor.set(0.5);
  verticalGuide.tint = 0x62d8ff;
  verticalGuide.alpha = 0.72;
  verticalGuide.setSize(1.5, 42);
  const horizontalGuide = new Sprite(Texture.WHITE);
  horizontalGuide.anchor.set(0.5);
  horizontalGuide.tint = 0xffc857;
  horizontalGuide.alpha = 0.72;
  horizontalGuide.setSize(34, 1.5);
  const noseMarker = new Graphics()
    .circle(0, 0, 4)
    .fill(0x69f68a)
    .circle(0, 0, 4)
    .stroke({ color: 0x142019, width: 1 });
  head.addChild(outline, verticalGuide, horizontalGuide, noseMarker);
  container.addChild(plate, head);
  return { container, head, horizontalGuide, noseMarker, outline, verticalGuide };
}

/** Applies one screen-space rectangle to a white texture used as a box side. */
function setBoxSide({
  height,
  side,
  width,
  x,
  y,
}: {
  height: number;
  side: Sprite;
  width: number;
  x: number;
  y: number;
}): void {
  side.position.set(x, y);
  side.width = Math.max(width, 0);
  side.height = Math.max(height, 0);
}

/** Bounds one pose-widget value to a closed interval. */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
