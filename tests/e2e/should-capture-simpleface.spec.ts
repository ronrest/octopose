import { expect, test } from "playwright/test";

test.describe("Standalone Simple Face page", () => {
  test("should expose independent BlazeFace controls and diagnostics", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.goto("/simpleface");

    await expect(page).toHaveTitle("Simple Face · Octopose");
    await expect(page.getByRole("heading", { name: "Detection settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Face detection preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start webcam" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Start face detection" })).toBeDisabled();
    await expect(page.getByLabel("Webcam resolution")).toHaveValue("640x480");
    await expect(page.getByLabel("Target inference rate")).toHaveValue("24");
    await expect(page.getByLabel("Compute delegate")).toHaveValue("CPU");
    await expect(page.getByText("BlazeFace short-range", { exact: true })).toBeVisible();
    await expect(page.getByText("Dedicated worker", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Set neutral baseline" })).toBeDisabled();
    await expect(page.getByLabel("Head center")).toHaveText("—");
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Octopose" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Motion capture demos" })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should select MediaPipe's module WASM loader in the real detector worker", async ({
    page,
  }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCameraOnly(page);
    await page.route("https://cdn.jsdelivr.net/**/wasm/*", async (route) => {
      await route.abort("failed");
    });
    await page.goto("/simpleface");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();

    const wasmLoaderRequest = page.waitForRequest((request) =>
      /vision_wasm(?:_module)?_internal\.js(?:\?|$)/.test(request.url()),
    );
    await page.getByRole("button", { name: "Start face detection" }).click();

    expect((await wasmLoaderRequest).url()).toContain("vision_wasm_module_internal.js");
    await expect(page.getByRole("alert")).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should render changing face boxes and all six points without per-frame React state", async ({
    page,
  }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSimplefaceMocks(page);
    await page.goto("/simpleface");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    await expect(page.getByText("Face detection is off", { exact: true })).toBeVisible();
    await expect(page.getByText("640 × 480", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start face detection" }).click();
    const stage = page.locator(".simpleface-stage");
    const detectionCanvas = page.locator("canvas.simpleface-pixi-canvas");
    await expect(stage).toHaveAttribute("data-face-count", "1");
    await expect(page.getByText("1 detected", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Average detection latency")).toHaveText(/Face \d+\.\d ms/);
    await expect(detectionCanvas).toBeVisible();
    await expect.poll(() => readCapturedResize(page)).toEqual([128, 128]);
    await expect(page.getByRole("button", { name: "Set neutral baseline" })).toBeEnabled();
    await expect(page.getByLabel("Head center")).toHaveText("X 0.360, Y 0.080");
    await expect(stage).toHaveAttribute("data-head-center-x", "0.360");
    await expect(stage).toHaveAttribute("data-head-center-y", "0.080");
    await expect(page.getByLabel("Head roll")).toHaveText("Set neutral");

    await page.getByRole("button", { name: "Set neutral baseline" }).click();
    await expect(stage).toHaveAttribute("data-neutral-baseline", "set");
    await expect(page.getByLabel("Head roll")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head yaw")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head pitch")).toHaveText("+0.0°");
    await expect(detectionCanvas).toHaveAttribute("data-pose-visualizer", "visible");

    const firstSequence = await readDetectionSequence(page);
    const firstOverlay = await detectionCanvas.screenshot();

    await advanceSyntheticFaces(page);
    await expect.poll(() => readDetectionSequence(page)).toBeGreaterThan(firstSequence);
    await expect(stage).toHaveAttribute("data-face-count", "2");
    await expect(page.getByText("2 detected", { exact: true })).toBeVisible();
    await expect
      .poll(async () => Math.abs(await readPoseMetric(stage, "headRoll")))
      .toBeGreaterThan(1);
    await expect
      .poll(async () => Math.abs(await readPoseMetric(stage, "headYaw")))
      .toBeGreaterThan(1);
    await expect
      .poll(async () => Math.abs(await readPoseMetric(stage, "headPitch")))
      .toBeGreaterThan(1);
    await expect
      .poll(async () =>
        Math.abs(await readCanvasPoseMetric(detectionCanvas, "posePitchGuideOffset")),
      )
      .toBeGreaterThan(5);
    await expect
      .poll(() => readCanvasPoseMetric(detectionCanvas, "posePitchGuideWidth"))
      .toBeLessThan(30);
    const secondSequence = await readDetectionSequence(page);
    const secondOverlay = await detectionCanvas.screenshot();
    expect(secondOverlay.equals(firstOverlay), "A second face should change the Pixi overlay").toBe(
      false,
    );

    await page.getByRole("button", { name: "Reset neutral baseline" }).click();
    await expect(page.getByLabel("Head roll")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head yaw")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head pitch")).toHaveText("+0.0°");

    await advanceSyntheticFaces(page);
    await expect.poll(() => readDetectionSequence(page)).toBeGreaterThan(secondSequence);
    await expect(stage).toHaveAttribute("data-face-count", "1");
    await expect
      .poll(async () => Math.abs(await readPoseMetric(stage, "headRoll")))
      .toBeGreaterThan(1);
    const thirdOverlay = await detectionCanvas.screenshot();
    expect(thirdOverlay.equals(secondOverlay), "The moved face should change the overlay").toBe(
      false,
    );

    await page.getByLabel("Mirrored").uncheck();
    await expect(stage).toHaveAttribute("data-head-center-x", "0.280");
    const unmirroredOverlay = await detectionCanvas.screenshot();
    expect(
      unmirroredOverlay.equals(thirdOverlay),
      "Changing mirror mode should immediately reproject the cached detection",
    ).toBe(false);

    await page.getByRole("button", { name: "Stop face detection" }).click();
    await expect(stage).toHaveAttribute("data-face-count", "0");
    await expect(detectionCanvas).toHaveAttribute("data-pose-visualizer", "hidden");
    await expect(page.getByLabel("Head center")).toHaveText("—");
    await expect(page.getByText("Face detection is off", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop webcam" }).click();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });
});

/** Captures browser errors so standalone scenarios retain the repository's console contract. */
function collectBrowserErrors(page: import("playwright/test").Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** Installs a camera stream while retaining the production worker and bitmap APIs. */
async function installSyntheticCameraOnly(page: import("playwright/test").Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The synthetic camera needs a 2D canvas context.");
    }
    context.fillStyle = "#d7dde9";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(30);

    const mediaDevices = navigator.mediaDevices ?? new EventTarget();
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: mediaDevices,
      });
    }
    Object.defineProperty(mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => stream,
    });
    Object.defineProperty(mediaDevices, "enumerateDevices", {
      configurable: true,
      value: async () => [
        {
          deviceId: "synthetic-camera",
          groupId: "simpleface-tests",
          kind: "videoinput",
          label: "Synthetic camera",
          toJSON: () => ({}),
        },
      ],
    });
  });
}

/** Installs deterministic camera, bitmap, and detector-worker browser doubles. */
async function installSimplefaceMocks(page: import("playwright/test").Page): Promise<void> {
  await page.addInitScript(() => {
    interface TestCamera {
      frameIndex: number;
      next(): Promise<void>;
      stream: MediaStream;
    }

    interface TestWindow extends Window {
      __simplefaceCapturedResize?: [number, number];
      __simplefaceTestCamera?: TestCamera;
    }

    const testWindow = window as TestWindow;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The synthetic face camera needs a 2D canvas context.");
    }

    let frameIndex = 0;
    const drawFrame = (): void => {
      context.fillStyle = ["#d8e2dc", "#ffe5d9", "#dbe7ff"][frameIndex] ?? "#d8e2dc";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#313a35";
      context.beginPath();
      context.arc(210 + frameIndex * 90, 220, 90, 0, Math.PI * 2);
      context.fill();
    };
    drawFrame();
    const stream = canvas.captureStream(30);
    testWindow.__simplefaceTestCamera = {
      get frameIndex() {
        return frameIndex;
      },
      stream,
      async next() {
        frameIndex = (frameIndex + 1) % 3;
        drawFrame();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };

    const mediaDevices = navigator.mediaDevices ?? new EventTarget();
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: mediaDevices,
      });
    }
    Object.defineProperty(mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => testWindow.__simplefaceTestCamera?.stream,
    });
    Object.defineProperty(mediaDevices, "enumerateDevices", {
      configurable: true,
      value: async () => [
        {
          deviceId: "synthetic-face-camera",
          groupId: "simpleface-tests",
          kind: "videoinput",
          label: "Synthetic face sequence",
          toJSON: () => ({}),
        },
      ],
    });
    Object.defineProperty(window, "createImageBitmap", {
      configurable: true,
      value: async (...argumentsList: unknown[]) => {
        const options = argumentsList.at(-1) as
          | { resizeWidth?: number; resizeHeight?: number }
          | undefined;
        testWindow.__simplefaceCapturedResize = [
          options?.resizeWidth ?? 0,
          options?.resizeHeight ?? 0,
        ];
        return { close: () => undefined } as ImageBitmap;
      },
    });

    class MockFaceDetectorWorker {
      public onerror: ((event: ErrorEvent) => void) | null = null;
      public onmessage: ((event: MessageEvent) => void) | null = null;
      private sequence = 0;
      private terminated = false;

      public postMessage(message: { type: string; frame?: ImageBitmap }): void {
        if (message.type === "dispose") {
          this.terminated = true;
          return;
        }
        if (message.type === "initialize") {
          window.setTimeout(() => this.emit({ type: "ready" }), 0);
          return;
        }

        message.frame?.close();
        this.sequence += 1;
        const currentFrameIndex = testWindow.__simplefaceTestCamera?.frameIndex ?? 0;
        window.setTimeout(() => {
          this.emit({
            type: "result",
            detections: createDetections(currentFrameIndex),
            latencyMilliseconds: 2.8 + currentFrameIndex,
            sequence: this.sequence,
          });
        }, 2);
      }

      public terminate(): void {
        this.terminated = true;
      }

      private emit(data: unknown): void {
        if (!this.terminated) {
          this.onmessage?.(new MessageEvent("message", { data }));
        }
      }
    }

    Object.defineProperty(window, "Worker", {
      configurable: true,
      value: MockFaceDetectorWorker,
    });

    /** Creates one moving face and a second face in the middle fixture frame. */
    function createDetections(currentFrameIndex: number): Float32Array {
      const firstFaceX = [0.16, 0.3, 0.48][currentFrameIndex] ?? 0.16;
      const faces = [
        createFaceRecord({
          frameIndex: currentFrameIndex,
          x: firstFaceX,
          y: 0.2,
          width: 0.32,
          height: 0.52,
          score: 0.96,
        }),
      ];
      if (currentFrameIndex === 1) {
        faces.push(
          createFaceRecord({
            frameIndex: 0,
            x: 0.04,
            y: 0.4,
            width: 0.2,
            height: 0.34,
            score: 0.88,
          }),
        );
      }
      return Float32Array.from(faces.flat());
    }

    /** Packs a box and six normalized keypoints in the production worker's 18-float format. */
    function createFaceRecord({
      frameIndex: recordFrameIndex,
      height,
      score,
      width,
      x,
      y,
    }: {
      frameIndex: number;
      height: number;
      score: number;
      width: number;
      x: number;
      y: number;
    }): number[] {
      const rollRadians = [0, 0.2, -0.16][recordFrameIndex] ?? 0;
      const yawShift = [0, 0.08, -0.07][recordFrameIndex] ?? 0;
      const pitchShift = [0, -0.08, 0.09][recordFrameIndex] ?? 0;
      const localPoints = [
        [0.3, 0.3],
        [0.7, 0.3],
        [0.5 + yawShift, 0.42 + pitchShift],
        [0.5, 0.6],
        [0.08, 0.42],
        [0.92, 0.42],
      ];
      const cosine = Math.cos(rollRadians);
      const sine = Math.sin(rollRadians);
      const points = localPoints.map(([localX = 0, localY = 0]) => {
        const offsetX = (localX - 0.5) * width;
        const offsetY = (localY - 0.45) * height;
        return [
          x + width * 0.5 + cosine * offsetX - sine * offsetY,
          y + height * 0.45 + sine * offsetX + cosine * offsetY,
        ];
      });
      return [x, y, width, height, 0, score, ...points.flat()];
    }
  });
}

/** Advances the deterministic camera through its three face arrangements. */
async function advanceSyntheticFaces(page: import("playwright/test").Page): Promise<void> {
  await page.evaluate(async () => {
    const testWindow = window as unknown as {
      __simplefaceTestCamera?: { next(): Promise<void> };
    };
    await testWindow.__simplefaceTestCamera?.next();
  });
}

/** Reads the last worker sequence displayed by the production preview host. */
async function readDetectionSequence(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".simpleface-stage").evaluate((element) => {
    return Number((element as HTMLElement).dataset.detectionSequence ?? 0);
  });
}

/** Reads one calibrated metric exposed by the production preview host. */
async function readPoseMetric(
  stage: import("playwright/test").Locator,
  name: "headPitch" | "headRoll" | "headYaw",
): Promise<number> {
  return stage.evaluate((element, metricName) => {
    return Number((element as HTMLElement).dataset[metricName] ?? 0);
  }, name);
}

/** Reads one numeric pose-visualizer diagnostic exposed by the Pixi canvas. */
async function readCanvasPoseMetric(
  canvas: import("playwright/test").Locator,
  name: "posePitchGuideOffset" | "posePitchGuideWidth",
): Promise<number> {
  return canvas.evaluate((element, metricName) => {
    return Number((element as HTMLCanvasElement).dataset[metricName] ?? 0);
  }, name);
}

/** Reads the resize options used to prepare the latest inference frame. */
async function readCapturedResize(
  page: import("playwright/test").Page,
): Promise<[number, number] | undefined> {
  return page.evaluate(() => {
    return (
      window as unknown as {
        __simplefaceCapturedResize?: [number, number];
      }
    ).__simplefaceCapturedResize;
  });
}
