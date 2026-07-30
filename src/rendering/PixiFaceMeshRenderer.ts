import { Application, Mesh, MeshGeometry, Texture } from "pixi.js";
import type { FaceConnectorSet } from "../facemesh/faceLandmarkerMessages";
import {
  buildFaceMeshLineTopology,
  type FaceMeshLineTopology,
  writeFaceMeshLinePositions,
} from "./faceMeshGeometry";

interface FaceMeshRuntime {
  geometry: MeshGeometry;
  mesh: Mesh;
  topology: FaceMeshLineTopology;
}

interface FaceMeshFrame {
  landmarks: Float32Array;
  mirrored: boolean;
  videoHeight: number;
  videoWidth: number;
}

/** Owns the independent Pixi application used only by the Face Mesh endpoint. */
export class PixiFaceMeshRenderer {
  private application: Application | null = null;
  private destroyed = false;
  private latestFrame: FaceMeshFrame | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private runtimes: FaceMeshRuntime[] = [];

  /** Initializes a transparent, demand-rendered Pixi surface over the webcam video. */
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
    application.canvas.className = "facemesh-pixi-canvas";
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
        this.renderLatestFrame();
      }
    });
    this.resizeObserver.observe(host);
    application.render();
  }

  /** Creates the stable GPU buffers used by every subsequent landmark result. */
  public setConnectors(connectorSets: FaceConnectorSet[]): void {
    this.destroyRuntimes();
    const application = this.application;
    if (!application) {
      return;
    }

    for (const connectorSet of connectorSets) {
      const topology = buildFaceMeshLineTopology(connectorSet);
      const geometry = new MeshGeometry({
        positions: topology.positions,
        uvs: topology.uvs,
        indices: topology.indices,
        topology: "triangle-list",
      });
      const mesh = new Mesh({ geometry, texture: Texture.WHITE, roundPixels: false });
      mesh.tint = topology.style.color;
      mesh.alpha = topology.style.alpha;
      mesh.visible = false;
      application.stage.addChild(mesh);
      this.runtimes.push({ geometry, mesh, topology });
    }
    application.render();
  }

  /** Uploads one result into existing buffers without creating Pixi objects or React state. */
  public update(frame: FaceMeshFrame): void {
    this.latestFrame = frame;
    this.renderLatestFrame();
  }

  /** Reprojects the cached landmarks after the user changes mirroring. */
  public setMirrored(mirrored: boolean): void {
    if (!this.latestFrame) {
      return;
    }
    this.latestFrame = { ...this.latestFrame, mirrored };
    this.renderLatestFrame();
  }

  /** Hides every line while retaining its allocated geometry for the next face. */
  public clear(): void {
    this.latestFrame = null;
    for (const runtime of this.runtimes) {
      runtime.mesh.visible = false;
    }
    this.application?.render();
  }

  /** Releases the isolated renderer, observer, scene nodes, and GPU buffers. */
  public destroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.destroyRuntimes();
    this.application?.destroy(
      { removeView: true, releaseGlobalResources: true },
      { children: true },
    );
    this.application = null;
  }

  /** Projects and uploads the most recent landmarks at the current host dimensions. */
  private renderLatestFrame(): void {
    const application = this.application;
    const frame = this.latestFrame;
    if (!application || !frame) {
      return;
    }

    for (const runtime of this.runtimes) {
      writeFaceMeshLinePositions({
        landmarks: frame.landmarks,
        projection: {
          width: application.screen.width,
          height: application.screen.height,
          videoWidth: frame.videoWidth,
          videoHeight: frame.videoHeight,
          mirrored: frame.mirrored,
        },
        target: runtime.geometry.positions,
        topology: runtime.topology,
      });
      runtime.geometry.getAttribute("aPosition").buffer.update();
      runtime.mesh.visible = true;
    }
    application.render();
  }

  /** Removes connector meshes before rebuilding or destroying the application. */
  private destroyRuntimes(): void {
    for (const runtime of this.runtimes) {
      runtime.mesh.removeFromParent();
      runtime.mesh.destroy();
      runtime.geometry.destroy();
    }
    this.runtimes = [];
  }
}
