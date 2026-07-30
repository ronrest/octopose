import { expect, test } from "playwright/test";

test.describe("Independent Face Mesh Calc page", () => {
  test("should expose calibration and grouped heuristic values without changing other pages", async ({
    page,
  }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.goto("/facemeshCalc");

    await expect(page).toHaveTitle("Face Mesh Calc · Octopose");
    await expect(page.getByRole("heading", { name: "Capture settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Calculated landmark preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Calculated face values" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pipeline timing" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Eyes" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Eyebrows" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mouth" })).toBeVisible();
    await expect(page.locator("[data-calculated-path]")).toHaveCount(9);
    await expect(page.getByLabel("Left eye open value")).toHaveText("—");
    await expect(page.getByRole("button", { name: "Capture rest pose" })).toBeDisabled();
    await expect(page.getByText("Landmarks only", { exact: true })).toBeVisible();
    await expect(page.getByText("Calculation thread").locator("..")).toContainText(
      "Immediate inline calculation",
    );
    await expect(page.getByLabel("Complete cycle time")).toHaveText("—");

    await page.goto("/facemesh");
    await expect(page).toHaveTitle("Face Mesh · Octopose");
    await expect(page.getByRole("heading", { name: "Landmark preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Calculated face values" })).toHaveCount(0);
    expect(browserErrors).toEqual([]);
  });

  test("should use the module WASM loader in its separate real worker", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCamera(page, false);
    await page.route("https://cdn.jsdelivr.net/**/wasm/*", async (route) => {
      await route.abort("failed");
    });
    await page.goto("/facemeshCalc");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    const wasmLoaderRequest = page.waitForRequest((request) =>
      /vision_wasm(?:_module)?_internal\.js(?:\?|$)/.test(request.url()),
    );
    await page.getByRole("button", { name: "Start motion capture" }).click();

    expect((await wasmLoaderRequest).url()).toContain("vision_wasm_module_internal.js");
    await expect(page.getByRole("alert")).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should calibrate, stream fast values, mirror gaze, and clean up", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCamera(page, true);
    await page.goto("/facemeshCalc");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    await page.getByRole("button", { name: "Start motion capture" }).click();
    await expect.poll(() => readWorkerConstructionCount(page)).toBe(1);

    const stage = page.locator(".facemesh-stage");
    const dashboard = page.locator(".facemesh-calc-dashboard");
    await expect(stage).toHaveAttribute("data-face-count", "1");
    await expect(page.getByRole("button", { name: "Capture rest pose" })).toBeEnabled();
    await expect(page.getByLabel("Average inference latency")).toHaveText(/Face \d+\.\d ms/);
    await expect(page.getByLabel("Left eye open value")).toHaveText("—");
    await expect.poll(() => readCapturedResize(page)).toEqual([256, 256]);

    await page.getByRole("button", { name: "Capture rest pose" }).click();
    await expect(dashboard).toHaveAttribute("data-baseline-ready", "true");
    await expect(dashboard).toHaveAttribute("data-has-values", "true");
    await expect(page.getByLabel("Left eye open value")).toHaveText("1.000");
    await expect(page.getByLabel("Right eye open value")).toHaveText("1.000");
    await expect(page.getByLabel("Horizontal gaze value")).toHaveText("0.000");
    await expect(page.getByLabel("Left brow open value")).toHaveText("0.000");
    await expect(page.getByLabel("Mouth width value")).toHaveText("1.000");

    const baselineSequence = await readLandmarkSequence(page);
    const baselineCalculationSequence = await readCalculationLandmarkSequence(page);
    await advanceSyntheticFace(page);
    await expect.poll(() => readLandmarkSequence(page)).toBeGreaterThan(baselineSequence);
    await expect
      .poll(() => readCalculationLandmarkSequence(page))
      .toBeGreaterThan(baselineCalculationSequence);
    await expect(page.getByLabel("Complete cycle time")).toHaveText(/\d+\.\d ms · \d+\.\d FPS/);
    for (const label of [
      "Webcam snapshot time",
      "Face model time",
      "Landmark packing time",
      "Worker and transfer time",
      "Calculated values time",
      "Post-processing time",
      "Next-frame pacing wait time",
    ]) {
      await expect(page.getByLabel(label)).toHaveText(/\d+\.\d ms/);
    }
    await expect.poll(() => readNumericOutput(page, "Left eye open value")).toBeGreaterThan(1.5);
    await expect.poll(() => readNumericOutput(page, "Left brow open value")).toBeGreaterThan(0.5);
    await expect.poll(() => readNumericOutput(page, "Mouth width value")).toBeGreaterThan(1.2);
    await expect.poll(() => readNumericOutput(page, "Mouth open value")).toBeGreaterThan(0.3);
    await expect.poll(() => readNumericOutput(page, "Smile likelihood value")).toBeGreaterThan(0.5);
    await expect.poll(() => readNumericOutput(page, "Horizontal gaze value")).toBeGreaterThan(0.1);
    await expect.poll(() => readCalculationMilliseconds(page)).toBeLessThan(10);

    const sequenceBeforeThrottleCheck = await readLandmarkSequence(page);
    const rendersBeforeThrottleCheck = await readDashboardRenderCount(page);
    await expect
      .poll(() => readLandmarkSequence(page))
      .toBeGreaterThan(sequenceBeforeThrottleCheck + 6);
    const sequenceAfterThrottleCheck = await readLandmarkSequence(page);
    const rendersAfterThrottleCheck = await readDashboardRenderCount(page);
    expect(rendersAfterThrottleCheck - rendersBeforeThrottleCheck).toBeLessThan(
      sequenceAfterThrottleCheck - sequenceBeforeThrottleCheck,
    );

    await page.getByLabel("Mirrored").uncheck();
    await expect.poll(() => readNumericOutput(page, "Horizontal gaze value")).toBeLessThan(-0.1);

    await page.getByRole("button", { name: "Stop motion capture" }).click();
    await expect(dashboard).toHaveAttribute("data-baseline-ready", "true");
    await expect(dashboard).toHaveAttribute("data-has-values", "false");
    await expect(page.getByLabel("Left eye open value")).toHaveText("—");
    await expect(page.getByLabel("Complete cycle time")).toHaveText("—");

    await page.getByRole("button", { name: "Stop webcam" }).click();
    await expect(dashboard).toHaveAttribute("data-baseline-ready", "false");
    await expect(page.getByText("Capture a rest pose to begin", { exact: true })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });
});

/** Captures browser errors so each standalone scenario retains the repository console contract. */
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

/** Installs a synthetic camera and, optionally, a deterministic landmark worker double. */
async function installSyntheticCamera(
  page: import("playwright/test").Page,
  mockWorker: boolean,
): Promise<void> {
  await page.addInitScript(
    ({ shouldMockWorker }) => {
      interface TestWindow extends Window {
        __facemeshCalcCapturedResize?: [number, number];
        __facemeshCalcFrameIndex?: number;
        __facemeshCalcNextFrame?: () => Promise<void>;
        __facemeshCalcWorkerConstructionCount?: number;
      }

      const testWindow = window as TestWindow;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("The synthetic calculated-face camera needs a 2D canvas context.");
      }
      testWindow.__facemeshCalcFrameIndex = 0;
      const drawFrame = (): void => {
        const expressive = testWindow.__facemeshCalcFrameIndex === 1;
        context.fillStyle = expressive ? "#5f476f" : "#32273a";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = expressive ? "#d7b6ea" : "#ad91be";
        context.beginPath();
        context.arc(320, 235, expressive ? 126 : 118, 0, Math.PI * 2);
        context.fill();
      };
      drawFrame();
      window.setInterval(drawFrame, 30);
      const stream = canvas.captureStream(30);
      testWindow.__facemeshCalcNextFrame = async () => {
        testWindow.__facemeshCalcFrameIndex = 1;
        drawFrame();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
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
        value: async () => stream,
      });
      Object.defineProperty(mediaDevices, "enumerateDevices", {
        configurable: true,
        value: async () => [
          {
            deviceId: "facemesh-calc-camera",
            groupId: "facemesh-calc-tests",
            kind: "videoinput",
            label: "Synthetic calculated-face camera",
            toJSON: () => ({}),
          },
        ],
      });

      if (!shouldMockWorker) {
        return;
      }
      testWindow.__facemeshCalcWorkerConstructionCount = 0;

      Object.defineProperty(window, "createImageBitmap", {
        configurable: true,
        value: async (...argumentsList: unknown[]) => {
          const options = argumentsList.at(-1) as
            | { resizeWidth?: number; resizeHeight?: number }
            | undefined;
          testWindow.__facemeshCalcCapturedResize = [
            options?.resizeWidth ?? 0,
            options?.resizeHeight ?? 0,
          ];
          return { close: () => undefined } as ImageBitmap;
        },
      });

      class MockFacemeshCalcWorker {
        public onerror: ((event: ErrorEvent) => void) | null = null;
        public onmessage: ((event: MessageEvent) => void) | null = null;
        private sequence = 0;
        private terminated = false;

        public constructor() {
          testWindow.__facemeshCalcWorkerConstructionCount =
            (testWindow.__facemeshCalcWorkerConstructionCount ?? 0) + 1;
        }

        public postMessage(message: { type: string; frame?: ImageBitmap }): void {
          if (message.type === "dispose") {
            this.terminated = true;
            return;
          }
          if (message.type === "initialize") {
            window.setTimeout(() => {
              this.emit({
                type: "ready",
                connectors: [
                  {
                    kind: "tessellation",
                    pairs: new Uint16Array([
                      33, 133, 133, 362, 362, 263, 61, 291, 13, 14, 234, 454,
                    ]),
                  },
                  { kind: "leftEye", pairs: new Uint16Array([362, 263, 385, 380]) },
                  { kind: "rightEye", pairs: new Uint16Array([33, 133, 158, 153]) },
                  { kind: "lips", pairs: new Uint16Array([61, 13, 13, 291, 291, 14, 14, 61]) },
                ],
              });
            }, 0);
            return;
          }

          message.frame?.close();
          this.sequence += 1;
          const frameIndex = testWindow.__facemeshCalcFrameIndex ?? 0;
          window.setTimeout(() => {
            this.emit({
              type: "result",
              landmarkPackingMilliseconds: 0.7,
              landmarks: createLandmarks(frameIndex === 1),
              latencyMilliseconds: 6.2,
              modelMilliseconds: 5.5,
              sequence: this.sequence,
            });
          }, 8);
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
        value: MockFacemeshCalcWorker,
      });

      /** Builds all 478 records with controlled neutral or expressive feature geometry. */
      function createLandmarks(expressive: boolean): Float32Array {
        const points: Array<[number, number, number]> = Array.from({ length: 478 }, () => [
          0.5, 0.5, 0,
        ]);
        const set = (index: number, x: number, y: number): void => {
          points[index] = [x, y, 0];
        };
        set(234, 0.22, 0.5);
        set(454, 0.78, 0.5);
        setEye({
          set,
          imageLeftCorner: 33,
          imageRightCorner: 133,
          centerX: 0.38,
          upperIndices: [158, 159, 160],
          lowerIndices: [153, 145, 144],
          browIndices: [70, 63, 105, 66, 107],
          irisCenterIndex: 468,
          irisRingIndices: [469, 470, 471, 472],
          expressive,
        });
        setEye({
          set,
          imageLeftCorner: 362,
          imageRightCorner: 263,
          centerX: 0.62,
          upperIndices: [385, 386, 387],
          lowerIndices: [380, 374, 373],
          browIndices: [300, 293, 334, 296, 336],
          irisCenterIndex: 473,
          irisRingIndices: [474, 475, 476, 477],
          expressive,
        });

        const halfMouthWidth = 0.09 * (expressive ? 1.25 : 1);
        const smileLift = expressive ? 0.025 : 0;
        const mouthOpening = expressive ? 0.08 : 0;
        set(61, 0.5 - halfMouthWidth, 0.68 - smileLift);
        set(291, 0.5 + halfMouthWidth, 0.68 - smileLift);
        set(13, 0.5, 0.68 - mouthOpening / 2);
        set(14, 0.5, 0.68 + mouthOpening / 2);
        return Float32Array.from(points.flat());
      }

      /** Writes one synthetic eye using the same anatomical point families as production. */
      function setEye({
        set,
        imageLeftCorner,
        imageRightCorner,
        centerX,
        upperIndices,
        lowerIndices,
        browIndices,
        irisCenterIndex,
        irisRingIndices,
        expressive,
      }: {
        set: (index: number, x: number, y: number) => void;
        imageLeftCorner: number;
        imageRightCorner: number;
        centerX: number;
        upperIndices: number[];
        lowerIndices: number[];
        browIndices: number[];
        irisCenterIndex: number;
        irisRingIndices: number[];
        expressive: boolean;
      }): void {
        const centerY = 0.4;
        const halfOpening = 0.012 * (expressive ? 1.7 : 1);
        const gazeX = expressive ? -0.035 : 0;
        const gazeY = expressive ? -0.012 : 0;
        set(imageLeftCorner, centerX - 0.07, centerY);
        set(imageRightCorner, centerX + 0.07, centerY);
        upperIndices.forEach((index) => {
          set(index, centerX, centerY - halfOpening);
        });
        lowerIndices.forEach((index) => {
          set(index, centerX, centerY + halfOpening);
        });
        browIndices.forEach((index) => {
          set(index, centerX, centerY - 0.055 - (expressive ? 0.025 : 0));
        });
        set(irisCenterIndex, centerX + gazeX, centerY + gazeY);
        const ring = [
          [centerX - 0.012 + gazeX, centerY + gazeY],
          [centerX + gazeX, centerY - 0.012 + gazeY],
          [centerX + 0.012 + gazeX, centerY + gazeY],
          [centerX + gazeX, centerY + 0.012 + gazeY],
        ];
        irisRingIndices.forEach((index, ringIndex) => {
          const point = ring[ringIndex] ?? [centerX, centerY];
          set(index, point[0] ?? centerX, point[1] ?? centerY);
        });
      }
    },
    { shouldMockWorker: mockWorker },
  );
}

/** Advances the deterministic camera and worker data from neutral to expressive. */
async function advanceSyntheticFace(page: import("playwright/test").Page): Promise<void> {
  await page.evaluate(async () => {
    await (
      window as unknown as {
        __facemeshCalcNextFrame?: () => Promise<void>;
      }
    ).__facemeshCalcNextFrame?.();
  });
}

/** Reads the last worker result sequence displayed by the production host. */
async function readLandmarkSequence(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".facemesh-stage").evaluate((element) => {
    return Number((element as HTMLElement).dataset.landmarkSequence ?? 0);
  });
}

/** Reads the landmark sequence most recently published by the inline metric calculation. */
async function readCalculationLandmarkSequence(
  page: import("playwright/test").Page,
): Promise<number> {
  return page.locator(".facemesh-calc-dashboard").evaluate((element) => {
    return Number((element as HTMLElement).dataset.calculationLandmarkSequence ?? 0);
  });
}

/** Confirms that motion capture creates only the Face Landmarker worker. */
async function readWorkerConstructionCount(page: import("playwright/test").Page): Promise<number> {
  return page.evaluate(() => {
    return (
      (
        window as unknown as {
          __facemeshCalcWorkerConstructionCount?: number;
        }
      ).__facemeshCalcWorkerConstructionCount ?? 0
    );
  });
}

/** Reads one numeric calculated-value output by its accessible label. */
async function readNumericOutput(
  page: import("playwright/test").Page,
  label: string,
): Promise<number> {
  return Number(await page.getByLabel(label).textContent());
}

/** Reads the production timing measurement attached to the dashboard. */
async function readCalculationMilliseconds(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".facemesh-calc-dashboard").evaluate((element) => {
    return Number(
      (element as HTMLElement).dataset.calculationMilliseconds ?? Number.POSITIVE_INFINITY,
    );
  });
}

/** Reads the number of deliberately throttled calculated-dashboard paints. */
async function readDashboardRenderCount(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".facemesh-calc-dashboard").evaluate((element) => {
    return Number((element as HTMLElement).dataset.dashboardRenderCount ?? 0);
  });
}

/** Reads the resize options used by the webcam capture loop. */
async function readCapturedResize(
  page: import("playwright/test").Page,
): Promise<[number, number] | undefined> {
  return page.evaluate(() => {
    return (
      window as unknown as {
        __facemeshCalcCapturedResize?: [number, number];
      }
    ).__facemeshCalcCapturedResize;
  });
}
