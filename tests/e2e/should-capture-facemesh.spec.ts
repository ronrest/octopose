import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "playwright/test";

const generatedFaceFixtures = [
  "face-neutral-front.png",
  "face-left-smile.png",
  "face-right-surprised.png",
];

test.describe("Standalone Face Mesh page", () => {
  test("should expose independent capture and performance controls", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.goto("/facemesh");

    await expect(page).toHaveTitle("Face Mesh · Octopose");
    await expect(page.getByRole("heading", { name: "Capture settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Landmark preview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start webcam" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Start motion capture" })).toBeDisabled();
    await expect(page.getByLabel("Webcam resolution")).toHaveValue("640x480");
    await expect(page.getByLabel("Inference resolution")).toHaveValue("256x256");
    await expect(page.getByLabel("Target inference rate")).toHaveValue("24");
    await expect(page.getByText("Dedicated worker", { exact: true })).toBeVisible();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Octopose" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Motion capture demos" })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("should select MediaPipe's module WASM loader in the real worker", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installSyntheticCameraOnly(page);
    await page.route("https://cdn.jsdelivr.net/**/wasm/*", async (route) => {
      await route.abort("failed");
    });
    await page.goto("/facemesh");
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

  test("should track generated face frames without per-frame React rendering", async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await installFacemeshMocks(page);
    await page.goto("/facemesh");
    await expect(page.getByText("PixiJS ready", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start webcam" }).click();
    await expect(page.getByRole("button", { name: "Stop webcam" })).toBeVisible();
    await expect(page.getByText("Motion capture is off", { exact: true })).toBeVisible();
    await expect(page.getByText("640 × 480", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start motion capture" }).click();
    const stage = page.locator(".facemesh-stage");
    const meshCanvas = page.locator("canvas.facemesh-pixi-canvas");
    await expect(stage).toHaveAttribute("data-face-count", "1");
    await expect(page.getByText("1 detected", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Average inference latency")).toHaveText(/Face \d+\.\d ms/);
    await expect(meshCanvas).toBeVisible();
    await expect.poll(() => readCapturedResize(page)).toEqual([256, 256]);

    const firstSequence = await readLandmarkSequence(page);
    const firstMesh = await meshCanvas.screenshot();
    const firstPreview = await stage.screenshot();

    await advanceGeneratedFace(page);
    await expect.poll(() => readLandmarkSequence(page)).toBeGreaterThan(firstSequence);
    const secondSequence = await readLandmarkSequence(page);
    const secondMesh = await meshCanvas.screenshot();
    const secondPreview = await stage.screenshot();
    expect(
      secondMesh.equals(firstMesh),
      "The landmark mesh should move with the smiling turn",
    ).toBe(false);
    expect(secondPreview.equals(firstPreview), "The generated webcam frame should change").toBe(
      false,
    );

    await advanceGeneratedFace(page);
    await expect.poll(() => readLandmarkSequence(page)).toBeGreaterThan(secondSequence);
    const thirdMesh = await meshCanvas.screenshot();
    expect(
      thirdMesh.equals(secondMesh),
      "The landmark mesh should follow the opposite turn and open-mouth expression",
    ).toBe(false);

    await page.getByLabel("Inference resolution").selectOption("128x128");
    await expect(page.getByLabel("Inference resolution")).toHaveValue("128x128");
    await advanceGeneratedFace(page);
    await expect.poll(() => readCapturedResize(page)).toEqual([128, 128]);

    await page.getByRole("button", { name: "Stop motion capture" }).click();
    await expect(stage).toHaveAttribute("data-face-count", "0");
    await expect(page.getByText("Motion capture is off", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop webcam" }).click();
    await expect(page.getByText("Webcam is off", { exact: true })).toBeVisible();
    expect(browserErrors).toEqual([]);
  });
});

/** Captures browser errors so each standalone scenario retains the repository's console contract. */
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
          groupId: "facemesh-tests",
          kind: "videoinput",
          label: "Synthetic camera",
          toJSON: () => ({}),
        },
      ],
    });
  });
}

/** Serves generated portraits and installs deterministic camera and worker browser doubles. */
async function installFacemeshMocks(page: import("playwright/test").Page): Promise<void> {
  const fixtureDirectory = path.resolve(process.cwd(), "tests/assets/facemesh");
  await page.route("**/__facemesh-fixtures/*", async (route) => {
    const filename = path.basename(new URL(route.request().url()).pathname);
    if (!generatedFaceFixtures.includes(filename)) {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      body: await readFile(path.join(fixtureDirectory, filename)),
      contentType: "image/png",
    });
  });

  await page.addInitScript(
    ({ fixtureUrls }) => {
      interface TestCamera {
        frameIndex: number;
        next(): Promise<void>;
        stream: MediaStream;
      }

      interface TestWindow extends Window {
        __facemeshCapturedResize?: [number, number];
        __facemeshTestCamera?: TestCamera;
      }

      const testWindow = window as TestWindow;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("The generated camera fixture needs a 2D canvas context.");
      }

      const loadImage = async (source: string): Promise<HTMLImageElement> => {
        const image = new Image();
        image.src = source;
        await image.decode();
        return image;
      };
      const cameraReady = Promise.all(fixtureUrls.map(loadImage)).then((images) => {
        let frameIndex = 0;
        const drawFrame = (): void => {
          const image = images[frameIndex];
          if (!image) {
            return;
          }
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
        };
        drawFrame();
        const stream = canvas.captureStream(30);
        const camera: TestCamera = {
          get frameIndex() {
            return frameIndex;
          },
          stream,
          async next() {
            frameIndex = (frameIndex + 1) % images.length;
            drawFrame();
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          },
        };
        testWindow.__facemeshTestCamera = camera;
        return camera;
      });

      const mediaDevices = navigator.mediaDevices ?? new EventTarget();
      if (!navigator.mediaDevices) {
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: mediaDevices,
        });
      }
      Object.defineProperty(mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => (await cameraReady).stream,
      });
      Object.defineProperty(mediaDevices, "enumerateDevices", {
        configurable: true,
        value: async () => [
          {
            deviceId: "generated-face-camera",
            groupId: "facemesh-tests",
            kind: "videoinput",
            label: "Generated face sequence",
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
          testWindow.__facemeshCapturedResize = [
            options?.resizeWidth ?? 0,
            options?.resizeHeight ?? 0,
          ];
          return { close: () => undefined } as ImageBitmap;
        },
      });

      class MockFaceLandmarkerWorker {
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
          const frameIndex = testWindow.__facemeshTestCamera?.frameIndex ?? 0;
          window.setTimeout(() => {
            this.emit({
              type: "result",
              landmarks: createLandmarks(frameIndex),
              latencyMilliseconds: 7.5 + frameIndex * 2,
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
        value: MockFaceLandmarkerWorker,
      });

      /** Produces an oval, eyes, and expression-varying mouth for each generated portrait. */
      function createLandmarks(frameIndex: number): Float32Array {
        const horizontalShift = [-0.12, 0.02, 0.14][frameIndex] ?? 0;
        const mouthDrop = [0.02, 0.055, 0.11][frameIndex] ?? 0.02;
        const points = [
          [0.5, 0.17],
          [0.68, 0.25],
          [0.76, 0.48],
          [0.65, 0.75],
          [0.5, 0.86],
          [0.35, 0.75],
          [0.24, 0.48],
          [0.32, 0.25],
          [0.41, 0.64 - mouthDrop / 2],
          [0.59, 0.64 - mouthDrop / 2],
          [0.59, 0.64 + mouthDrop],
          [0.41, 0.64 + mouthDrop],
          [0.35, 0.4],
          [0.44, 0.4],
          [0.56, 0.4],
          [0.65, 0.4],
        ];
        return Float32Array.from(points.flatMap(([x = 0, y = 0]) => [x + horizontalShift, y, 0]));
      }
    },
    {
      fixtureUrls: generatedFaceFixtures.map((filename) => `/__facemesh-fixtures/${filename}`),
    },
  );
}

/** Advances from neutral to smile to surprise in the generated webcam sequence. */
async function advanceGeneratedFace(page: import("playwright/test").Page): Promise<void> {
  await page.evaluate(async () => {
    const testWindow = window as unknown as {
      __facemeshTestCamera?: { next(): Promise<void> };
    };
    await testWindow.__facemeshTestCamera?.next();
  });
}

/** Reads the last worker sequence displayed by the production preview host. */
async function readLandmarkSequence(page: import("playwright/test").Page): Promise<number> {
  return page.locator(".facemesh-stage").evaluate((element) => {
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
        __facemeshCapturedResize?: [number, number];
      }
    ).__facemeshCapturedResize;
  });
}
