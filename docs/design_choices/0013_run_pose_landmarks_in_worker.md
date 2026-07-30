# DESIGN CHOICE: 0013 - Run Pose Landmarks in a One-Frame Worker

MediaPipe Pose Landmarker's web `detectForVideo` call is synchronous. Full-body inference is also
more expensive than updating the page's controls or the small Pixi overlay. Running inference in
React's animation callback would therefore make input, layout, and webcam preview updates compete
with the model.

## Approaches considered

### Run `detectForVideo` on the main thread

This is the shortest version and resembles MediaPipe's introductory example. It blocks the browser
thread for every inference, however, and would make the UI increasingly uneven on slower devices.
Storing every result in React state would add a component render to every model result even though
only Pixi needs the high-frequency coordinates.

### Post every webcam frame to a worker

This keeps inference off the main thread but allows the queue to grow whenever the model is slower
than the camera. The user would then see an increasingly old pose even though the application was
still processing at full speed. Sending full-resolution frames would also transfer more pixel data
than the selected inference size needs.

### Use a worker with strict back-pressure

The selected approach transfers a resized `ImageBitmap` to a dedicated module worker and refuses to
capture another inference frame until that worker returns. The queue therefore contains at most one
frame. The worker flattens both normalized image landmarks and world landmarks into transferable
`Float32Array` values, while React state changes only for control state, errors, and pose-presence
transitions.

Because Vite emits a module worker, `FilesetResolver` explicitly selects MediaPipe's module WASM
loader. The classic loader does not publish its module factory correctly in this environment.
MediaPipe's canonical `POSE_CONNECTIONS` list is transferred only when the model becomes ready.

Pixi renders only on a pose result, mirror change, or resize. Its line topology and 33 landmark
markers remain allocated and are updated in place. This avoids rebuilding vector paths or running
an idle 60 FPS ticker.

The WASM runtime and Pose Landmarker Lite model remain pinned remote assets. Starting pose tracking
therefore needs network access unless those files are self-hosted later.
