# DESIGN CHOICE: 0011 - Run Face Landmark Inference in a Dedicated Worker

MediaPipe's web `detectForVideo` call is synchronous. Running it in the React component's animation
loop would block input and layout on every inference frame, and sending every webcam frame to a
worker without back-pressure would replace UI jank with an unbounded queue and increasing latency.

## Attempted Approaches and Issues

The referenced MediaPipe demo calls `detectForVideo` from a `requestAnimationFrame` callback on the
main thread and redraws a 2D canvas every frame. That is compact, but inference and drawing compete
with React, layout, and input. Storing every landmark result in React state would also schedule a
component render for each detected frame even though only the Pixi GPU buffers need those values.

Posting raw-resolution frames to a worker removes inference from the main thread but copies more
pixel data than the configured model input needs. Allowing multiple `ImageBitmap` transfers while a
previous inference is active makes the preview increasingly stale when inference is slower than
the requested frame rate.

## Choice Made

The Face Mesh page transfers a resized `ImageBitmap` to a module worker and never permits more than
one frame to be in flight. The worker owns the synchronous MediaPipe call, flattens one face into a
transferable `Float32Array`, and sends only those coordinates back. Capture resolution, inference
resolution, requested inference rate, delegate, and confidence thresholds remain independently
configurable.

Because Vite emits the dedicated worker as an ES module, the worker explicitly asks MediaPipe's
`FilesetResolver` for the ES-module WASM loader. The default classic loader does not expose its
`ModuleFactory` inside a module worker and fails before the face model can initialize.

Landmarks flow through refs directly into persistent Pixi mesh geometry. React state changes only
for user controls and low-frequency transitions such as camera state, worker readiness, errors, or
face presence. Pixi renders on result or resize instead of running an idle 60 FPS ticker. The WASM
runtime and float16 face model remain pinned remote assets, so starting tracking requires network
access unless those URLs are self-hosted in a future change.
