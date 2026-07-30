import { expect, test } from "playwright/test";

test.describe("Standalone Pose page", () => {
  test("should expose independent single-pose controls and diagnostics", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.goto("/pose");

    await expect(page).toHaveTitle("Pose · Octopose");
    await expect(page.getByRole("heading", { name: "Pose settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pose landmark preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start webcam" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Start pose tracking" })).toBeDisabled();
    await expect(page.getByLabel("Webcam resolution")).toHaveValue("640x480");
    await expect(page.getByLabel("Inference resolution")).toHaveValue("256x192");
    await expect(page.getByLabel("Target inference rate")).toHaveValue("24");
    await expect(page.getByText("Pose Landmarker Lite", { exact: true })).toBeVisible();
    await expect(page.getByText("Dedicated worker", { exact: true })).toBeVisible();
    await expect(page.getByText("Disabled", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Approximate head pose" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Set neutral baseline" })).toBeDisabled();
    await expect(page.getByLabel("Head center")).toHaveText("—");
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();
    await expect(page.locator(".pose-stage")).toHaveAttribute(
      "data-segmentation-masks",
      "disabled",
    );

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Octopose" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Motion capture demos" })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should select MediaPipe's module WASM loader in the real pose worker", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCameraOnly(page);
    await page.route("https://cdn.jsdelivr.net/**/wasm/*", async (route) => {
      await route.abort("failed");
    });
    await page.goto("/pose");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();

    const wasmLoaderRequest = page.waitForRequest((request) =>
      /vision_wasm(?:_module)?_internal\.js(?:\?|$)/.test(request.url()),
    );
    await page.getByRole("button", { name: "Start pose tracking" }).click();

    expect((await wasmLoaderRequest).url()).toContain("vision_wasm_module_internal.js");
    await expect(page.getByRole("alert")).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should render moving pose points and skeleton without per-frame React state", async ({
    page,
  }) => {
    const browserErrors = collectBrowserErrors(page);
    await installPoseMocks(page);
    await page.goto("/pose");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    await expect(page.getByText("Pose tracking is off", { exact: true })).toBeVisible();
    await expect(page.getByText("640 × 480", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start pose tracking" }).click();
    const stage = page.locator(".pose-stage");
    const poseCanvas = page.locator("canvas.pose-pixi-canvas");
    await expect(stage).toHaveAttribute("data-pose-count", "1");
    await expect(stage).toHaveAttribute("data-world-landmark-count", "33");
    await expect(page.getByText("1 detected", { exact: true })).toBeVisible();
    await expect(stage).toHaveAttribute("data-head-pose", "ready");
    await expect(page.getByRole("button", { name: "Set neutral baseline" })).toBeEnabled();
    await expect(page.getByLabel("Head center")).toHaveText(/X 0\.000, Y 0\.660/);
    await expect(page.getByLabel("Head roll")).toHaveText("Set neutral");
    await expect(page.getByLabel("Average pose inference latency")).toHaveText(/Pose \d+\.\d ms/);
    await expect(poseCanvas).toBeVisible();
    await expect.poll(() => readCapturedResize(page)).toEqual([256, 192]);
    await expect
      .poll(() => readInitializationConfiguration(page))
      .toMatchObject({
        numPoses: 1,
        outputSegmentationMasks: false,
      });

    await page.getByRole("button", { name: "Set neutral baseline" }).click();
    await expect(stage).toHaveAttribute("data-neutral-baseline", "set");
    await expect(page.getByLabel("Head roll")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head yaw")).toHaveText("+0.0°");
    await expect(page.getByLabel("Head pitch")).toHaveText("+0.0°");
    await expect(poseCanvas).toHaveAttribute("data-pose-visualizer", "visible");

    const firstSequence = await readLandmarkSequence(page);
    const firstOverlay = await poseCanvas.screenshot();

    await advanceSyntheticPose(page);
    await expect.poll(() => readLandmarkSequence(page)).toBeGreaterThan(firstSequence);
    await expect
      .poll(async () => Number((await stage.getAttribute("data-head-yaw")) ?? 0))
      .toBeGreaterThan(1);
    const secondSequence = await readLandmarkSequence(page);
    const secondOverlay = await poseCanvas.screenshot();
    expect(secondOverlay.equals(firstOverlay), "Raised arms should change the pose overlay").toBe(
      false,
    );

    await advanceSyntheticPose(page);
    await expect.poll(() => readLandmarkSequence(page)).toBeGreaterThan(secondSequence);
    await expect
      .poll(async () => Math.abs(Number((await stage.getAttribute("data-head-roll")) ?? 0)))
      .toBeGreaterThan(1);
    await expect
      .poll(async () => Math.abs(Number((await stage.getAttribute("data-head-pitch")) ?? 0)))
      .toBeGreaterThan(1);
    const thirdOverlay = await poseCanvas.screenshot();
    expect(thirdOverlay.equals(secondOverlay), "A body lean should change the pose overlay").toBe(
      false,
    );

    await page.getByLabel("Mirrored").uncheck();
    await expect(page.getByLabel("Head center")).toHaveText(/X 0\.160, Y /);
    const unmirroredOverlay = await poseCanvas.screenshot();
    expect(
      unmirroredOverlay.equals(thirdOverlay),
      "Changing mirror mode should immediately reproject the cached pose",
    ).toBe(false);

    await page.getByLabel("Inference resolution").selectOption("160x120");
    await advanceSyntheticPose(page);
    await expect.poll(() => readCapturedResize(page)).toEqual([160, 120]);

    await page.getByRole("button", { name: "Stop pose tracking" }).click();
    await expect(stage).toHaveAttribute("data-pose-count", "0");
    await expect(stage).toHaveAttribute("data-world-landmark-count", "0");
    await expect(page.getByText("Pose tracking is off", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop webcam" }).click();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });
});

/** Captures browser errors so every standalone pose scenario retains the console contract. */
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

/** Installs a camera stream while retaining the production Worker and createImageBitmap APIs. */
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
          groupId: "pose-tests",
          kind: "videoinput",
          label: "Synthetic camera",
          toJSON: () => ({}),
        },
      ],
    });
  });
}

/** Installs deterministic camera, bitmap, and Pose Landmarker worker browser doubles. */
async function installPoseMocks(page: import("playwright/test").Page): Promise<void> {
  await page.addInitScript(() => {
    interface TestCamera {
      frameIndex: number;
      next(): Promise<void>;
      stream: MediaStream;
    }

    interface TestWindow extends Window {
      __poseCapturedResize?: [number, number];
      __poseInitializeConfiguration?: Record<string, unknown>;
      __poseTestCamera?: TestCamera;
    }

    const testWindow = window as TestWindow;
    const cameraCanvas = document.createElement("canvas");
    cameraCanvas.width = 640;
    cameraCanvas.height = 480;
    const context = cameraCanvas.getContext("2d");
    if (!context) {
      throw new Error("The synthetic pose camera needs a 2D canvas context.");
    }

    let frameIndex = 0;
    const drawFrame = (): void => {
      const centerX = [320, 320, 370][frameIndex] ?? 320;
      const handY = [220, 90, 180][frameIndex] ?? 220;
      context.fillStyle = ["#dce8e4", "#e5e0f0", "#dce6f4"][frameIndex] ?? "#dce8e4";
      context.fillRect(0, 0, cameraCanvas.width, cameraCanvas.height);
      context.strokeStyle = "#34423c";
      context.lineWidth = 18;
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(centerX, 150);
      context.lineTo(centerX, 320);
      context.moveTo(centerX, 190);
      context.lineTo(centerX - 120, handY);
      context.moveTo(centerX, 190);
      context.lineTo(centerX + 120, handY);
      context.moveTo(centerX, 320);
      context.lineTo(centerX - 70, 445);
      context.moveTo(centerX, 320);
      context.lineTo(centerX + 70, 445);
      context.stroke();
      context.beginPath();
      context.arc(centerX, 110, 48, 0, Math.PI * 2);
      context.stroke();
    };
    drawFrame();
    const stream = cameraCanvas.captureStream(30);
    testWindow.__poseTestCamera = {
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
      value: async () => testWindow.__poseTestCamera?.stream,
    });
    Object.defineProperty(mediaDevices, "enumerateDevices", {
      configurable: true,
      value: async () => [
        {
          deviceId: "synthetic-pose-camera",
          groupId: "pose-tests",
          kind: "videoinput",
          label: "Synthetic pose sequence",
          toJSON: () => ({}),
        },
      ],
    });
    Object.defineProperty(window, "createImageBitmap", {
      configurable: true,
      value: async (...argumentsList: unknown[]) => {
        const options = argumentsList.at(-1) as
          | { resizeHeight?: number; resizeWidth?: number }
          | undefined;
        testWindow.__poseCapturedResize = [options?.resizeWidth ?? 0, options?.resizeHeight ?? 0];
        return { close: () => undefined } as ImageBitmap;
      },
    });

    class MockPoseLandmarkerWorker {
      public onerror: ((event: ErrorEvent) => void) | null = null;
      public onmessage: ((event: MessageEvent) => void) | null = null;
      private sequence = 0;
      private terminated = false;

      public postMessage(message: {
        configuration?: Record<string, unknown>;
        frame?: ImageBitmap;
        type: string;
      }): void {
        if (message.type === "dispose") {
          this.terminated = true;
          return;
        }
        if (message.type === "initialize") {
          testWindow.__poseInitializeConfiguration = message.configuration;
          window.setTimeout(() => {
            this.emit({
              type: "ready",
              connections: new Uint16Array([
                11, 12, 11, 13, 13, 15, 12, 14, 14, 16, 11, 23, 12, 24, 23, 24, 23, 25, 25, 27, 24,
                26, 26, 28, 15, 17, 15, 19, 15, 21, 16, 18, 16, 20, 16, 22, 27, 29, 29, 31, 28, 30,
                30, 32,
              ]),
            });
          }, 0);
          return;
        }

        message.frame?.close();
        this.sequence += 1;
        const currentFrame = testWindow.__poseTestCamera?.frameIndex ?? 0;
        window.setTimeout(() => {
          const normalizedLandmarks = createNormalizedLandmarks(currentFrame);
          this.emit({
            type: "result",
            normalizedLandmarks,
            worldLandmarks: createWorldLandmarks(normalizedLandmarks),
            latencyMilliseconds: 11.5 + currentFrame * 1.5,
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
      value: MockPoseLandmarkerWorker,
    });

    /** Produces all 33 landmarks for neutral, raised-arm, and leaning test poses. */
    function createNormalizedLandmarks(currentFrame: number): Float32Array {
      const points: Array<[number, number, number, number]> = Array.from({ length: 33 }, () => [
        0.5, 0.5, 0, 0.96,
      ]);
      const horizontalShift = [0, 0, 0.08][currentFrame] ?? 0;
      const handY = [0.47, 0.2, 0.4][currentFrame] ?? 0.47;
      const setPoint = (index: number, x: number, y: number, z = 0): void => {
        points[index] = [x + horizontalShift, y, z, 0.96];
      };

      const noseX = currentFrame === 1 ? 0.525 : 0.5;
      const noseY = currentFrame === 2 ? 0.145 : 0.16;
      const leftEyeY = currentFrame === 2 ? 0.13 : 0.14;
      const rightEyeY = currentFrame === 2 ? 0.15 : 0.14;
      setPoint(0, noseX, noseY, -0.12);
      setPoint(1, 0.48, leftEyeY, -0.1);
      setPoint(2, 0.46, leftEyeY, -0.1);
      setPoint(3, 0.44, leftEyeY + 0.01, -0.08);
      setPoint(4, 0.52, rightEyeY, -0.1);
      setPoint(5, 0.54, rightEyeY, -0.1);
      setPoint(6, 0.56, rightEyeY + 0.01, -0.08);
      setPoint(7, 0.41, 0.18);
      setPoint(8, 0.59, 0.18);
      setPoint(9, 0.47, 0.2);
      setPoint(10, 0.53, 0.2);
      setPoint(11, 0.39, 0.32);
      setPoint(12, 0.61, 0.32);
      setPoint(13, 0.31, currentFrame === 1 ? 0.25 : 0.42);
      setPoint(14, 0.69, currentFrame === 1 ? 0.25 : 0.42);
      setPoint(15, 0.22, handY, -0.04);
      setPoint(16, 0.78, handY, -0.04);
      setPoint(17, 0.2, handY + 0.02);
      setPoint(18, 0.8, handY + 0.02);
      setPoint(19, 0.19, handY);
      setPoint(20, 0.81, handY);
      setPoint(21, 0.21, handY - 0.02);
      setPoint(22, 0.79, handY - 0.02);
      setPoint(23, 0.43, 0.57);
      setPoint(24, 0.57, 0.57);
      setPoint(25, 0.4, 0.73);
      setPoint(26, 0.6, 0.73);
      setPoint(27, 0.37, 0.9);
      setPoint(28, 0.63, 0.9);
      setPoint(29, 0.35, 0.93);
      setPoint(30, 0.65, 0.93);
      setPoint(31, 0.4, 0.95);
      setPoint(32, 0.6, 0.95);

      return Float32Array.from(points.flat());
    }

    /** Converts the normalized fixture into plausible hip-relative metric coordinates. */
    function createWorldLandmarks(normalized: Float32Array): Float32Array {
      const world = new Float32Array(normalized.length);
      for (let index = 0; index < 33; index += 1) {
        const offset = index * 4;
        world[offset] = ((normalized[offset] ?? 0.5) - 0.5) * 1.5;
        world[offset + 1] = ((normalized[offset + 1] ?? 0.57) - 0.57) * 1.8;
        world[offset + 2] = normalized[offset + 2] ?? 0;
        world[offset + 3] = normalized[offset + 3] ?? 0;
      }
      return world;
    }
  });
}

/** Advances to the next synthetic body pose. */
async function advanceSyntheticPose(page: import("playwright/test").Page): Promise<void> {
  await page.evaluate(async () => {
    const testWindow = window as unknown as {
      __poseTestCamera?: { next(): Promise<void> };
    };
    await testWindow.__poseTestCamera?.next();
  });
}

/** Reads the last worker sequence displayed by the production preview host. */
async function readLandmarkSequence(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".pose-stage").evaluate((element) => {
    return Number((element as HTMLElement).dataset.landmarkSequence ?? 0);
  });
}

/** Reads the resize options used to prepare the latest inference frame. */
async function readCapturedResize(
  page: import("playwright/test").Page,
): Promise<[number, number] | undefined> {
  return page.evaluate(() => {
    return (
      window as unknown as {
        __poseCapturedResize?: [number, number];
      }
    ).__poseCapturedResize;
  });
}

/** Reads the fixed single-pose, no-mask configuration sent to the worker. */
async function readInitializationConfiguration(
  page: import("playwright/test").Page,
): Promise<Record<string, unknown> | undefined> {
  return page.evaluate(() => {
    return (
      window as unknown as {
        __poseInitializeConfiguration?: Record<string, unknown>;
      }
    ).__poseInitializeConfiguration;
  });
}
