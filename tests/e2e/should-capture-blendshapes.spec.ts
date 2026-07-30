import { expect, test } from "playwright/test";

test.describe("Standalone Blendshapes page", () => {
  test("should expose all grouped coefficients and capture controls", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.goto("/blendshapes");

    await expect(page).toHaveTitle("Blendshapes · Octopose");
    await expect(page.getByRole("heading", { name: "Capture settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Expression preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Blendshape signals" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Brows" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Eyes" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mouth sides" })).toBeVisible();
    await expect(page.locator("[data-blendshape-name]")).toHaveCount(52);
    await expect(page.getByLabel("mouthSmileLeft score")).toHaveText("0.000");
    await expect(page.getByRole("slider", { name: "Highlight threshold" })).toHaveValue("0.5");
    await expect(page.getByRole("button", { name: "Start webcam" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Start motion capture" })).toBeDisabled();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Octopose" })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should select MediaPipe's module WASM loader in the real worker", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCamera(page, false);
    await page.route("https://cdn.jsdelivr.net/**/wasm/*", async (route) => {
      await route.abort("failed");
    });
    await page.goto("/blendshapes");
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

  test("should stream scores, highlight threshold crossings, and clean up", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCamera(page, true);
    await page.goto("/blendshapes");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    await expect(page.getByText("Motion capture is off", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start motion capture" }).click();
    const stage = page.locator(".facemesh-stage");
    const dashboard = page.locator(".blendshape-dashboard");
    const meshCanvas = page.locator("canvas.facemesh-pixi-canvas");
    const eyeBlinkLeft = page.locator('[data-blendshape-name="eyeBlinkLeft"]');
    const mouthSmileLeft = page.locator('[data-blendshape-name="mouthSmileLeft"]');

    await expect(stage).toHaveAttribute("data-face-count", "1");
    await expect(page.getByText("1 detected", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Average inference latency")).toHaveText(/Blend \d+\.\d ms/);
    await expect(page.getByLabel("mouthSmileLeft score")).toHaveText("0.780");
    await expect(page.getByLabel("eyeBlinkLeft score")).toHaveText("0.200");
    await expect(mouthSmileLeft).toHaveClass(/is-detected/);
    await expect(eyeBlinkLeft).not.toHaveClass(/is-detected/);
    await expect(dashboard).toHaveAttribute("data-detected-count", "3");
    await expect(meshCanvas).toBeVisible();
    await expect.poll(() => readCapturedResize(page)).toEqual([256, 256]);

    await page.getByRole("slider", { name: "Highlight threshold" }).fill("0.8");
    await expect(mouthSmileLeft).not.toHaveClass(/is-detected/);
    await expect(dashboard).toHaveAttribute("data-detected-count", "0");

    await page.getByRole("slider", { name: "Highlight threshold" }).fill("0.15");
    await expect(eyeBlinkLeft).toHaveClass(/is-detected/);
    await expect(dashboard).toHaveAttribute("data-detected-count", "4");

    await page.getByLabel("Inference resolution").selectOption("128x128");
    await advanceSyntheticCamera(page);
    await expect.poll(() => readCapturedResize(page)).toEqual([128, 128]);

    await page.getByRole("button", { name: "Stop motion capture" }).click();
    await expect(stage).toHaveAttribute("data-face-count", "0");
    await expect(page.getByLabel("mouthSmileLeft score")).toHaveText("0.000");
    await expect(dashboard).toHaveAttribute("data-detected-count", "0");
    await expect(page.getByText("Motion capture is off", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Stop webcam" }).click();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();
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

/**
 * Installs a generated camera and optionally replaces the blendshape worker with deterministic data.
 */
async function installSyntheticCamera(
  page: import("playwright/test").Page,
  mockWorker: boolean,
): Promise<void> {
  await page.addInitScript(
    ({ shouldMockWorker }) => {
      interface BlendshapeTestWindow extends Window {
        __blendshapeAdvanceFrame?: () => void;
        __blendshapeCapturedResize?: [number, number];
      }

      const testWindow = window as BlendshapeTestWindow;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("The synthetic camera needs a 2D canvas context.");
      }
      context.fillStyle = "#352619";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#ffcc8b";
      context.beginPath();
      context.arc(320, 240, 140, 0, Math.PI * 2);
      context.fill();
      const stream = canvas.captureStream(30);
      let frameMarker = 0;
      testWindow.__blendshapeAdvanceFrame = (): void => {
        frameMarker = frameMarker === 0 ? 1 : 0;
        context.fillStyle = frameMarker === 0 ? "#352619" : "#36271a";
        context.fillRect(0, 0, 2, 2);
        const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
          requestFrame?: () => void;
        };
        track?.requestFrame?.();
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
            deviceId: "blendshape-camera",
            groupId: "blendshape-tests",
            kind: "videoinput",
            label: "Synthetic expression camera",
            toJSON: () => ({}),
          },
        ],
      });

      if (!shouldMockWorker) {
        return;
      }

      Object.defineProperty(window, "createImageBitmap", {
        configurable: true,
        value: async (...argumentsList: unknown[]) => {
          const options = argumentsList.at(-1) as
            | { resizeWidth?: number; resizeHeight?: number }
            | undefined;
          testWindow.__blendshapeCapturedResize = [
            options?.resizeWidth ?? 0,
            options?.resizeHeight ?? 0,
          ];
          return { close: () => undefined } as ImageBitmap;
        },
      });

      class MockBlendshapeWorker {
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
            window.setTimeout(() => {
              this.emit({
                type: "ready",
                connectors: [
                  {
                    kind: "tessellation",
                    pairs: new Uint16Array([
                      0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 0, 0, 4, 2, 6,
                    ]),
                  },
                  { kind: "faceOval", pairs: new Uint16Array([0, 1, 1, 2, 2, 3, 3, 4]) },
                  { kind: "lips", pairs: new Uint16Array([8, 9, 9, 10, 10, 11, 11, 8]) },
                  { kind: "leftEye", pairs: new Uint16Array([12, 13]) },
                  { kind: "rightEye", pairs: new Uint16Array([14, 15]) },
                ],
              });
            }, 0);
            return;
          }

          message.frame?.close();
          this.sequence += 1;
          window.setTimeout(() => {
            this.emit({
              type: "result",
              blendshapes: createBlendshapeScores(),
              landmarks: createLandmarks(),
              latencyMilliseconds: 8.4,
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
        value: MockBlendshapeWorker,
      });

      /** Produces four threshold-distinct expression scores in canonical model order. */
      function createBlendshapeScores(): Float32Array {
        const scores = new Float32Array(52);
        scores[8] = 0.2;
        scores[24] = 0.64;
        scores[43] = 0.78;
        scores[44] = 0.56;
        return scores;
      }

      /** Produces enough stable points for the production Pixi preview topology double. */
      function createLandmarks(): Float32Array {
        const points = [
          [0.5, 0.17],
          [0.68, 0.25],
          [0.76, 0.48],
          [0.65, 0.75],
          [0.5, 0.86],
          [0.35, 0.75],
          [0.24, 0.48],
          [0.32, 0.25],
          [0.41, 0.62],
          [0.59, 0.62],
          [0.59, 0.69],
          [0.41, 0.69],
          [0.35, 0.4],
          [0.44, 0.4],
          [0.56, 0.4],
          [0.65, 0.4],
        ];
        return Float32Array.from(points.flatMap(([x = 0, y = 0]) => [x, y, 0]));
      }
    },
    { shouldMockWorker: mockWorker },
  );
}

/** Requests a fresh generated video frame after a capture-setting change. */
async function advanceSyntheticCamera(page: import("playwright/test").Page): Promise<void> {
  await page.evaluate(() => {
    (
      window as unknown as {
        __blendshapeAdvanceFrame?: () => void;
      }
    ).__blendshapeAdvanceFrame?.();
  });
}

/** Reads the resize requested by the production webcam capture loop. */
async function readCapturedResize(
  page: import("playwright/test").Page,
): Promise<[number, number] | undefined> {
  return page.evaluate(() => {
    return (
      window as unknown as {
        __blendshapeCapturedResize?: [number, number];
      }
    ).__blendshapeCapturedResize;
  });
}
