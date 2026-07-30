# DESIGN CHOICE: 0015 - Keep Face Mesh metrics inline after rearming capture

The Face Mesh Calc page must make the next camera frame eligible for inference as soon as raw
landmarks arrive, while also publishing its nine derived controls with minimal latency. The metric
function is fixed-cost and extremely small, so throughput and output latency do not benefit from
the same threading choices as MediaPipe inference.

## Attempted Approaches and Issues

### Put calculated values in a second module worker

A dedicated calculation worker appeared to offer true overlap with the next Face Landmarker pass.
In practice, each raw result required a 5,736-byte array copy, an outbound `postMessage`, worker
scheduling, structured cloning of the baseline, a return `postMessage`, and another main-thread
task before the values could reach the DOM.

The calculation itself takes much less than one millisecond. Cross-thread overhead therefore
dominated the useful work and added about 20 milliseconds of observed output latency. It could also
compete with the MediaPipe worker for CPU time on devices with fewer available cores.

### Calculate inside the Face Landmarker worker

This avoids a second worker hop, but `detectForVideo()` and metric calculation would share one
worker event loop. It also couples public control formulas to the model worker and still prevents
that worker from accepting its next inference message until calculation finishes.

### Wait to schedule capture until after inline calculation

Inline calculation is fast, but ordering capture after all metric and DOM work creates an
unnecessary serial dependency and makes future formula growth more likely to delay camera capture.

## Choice Made

Use one worker only for synchronous MediaPipe inference. A continuously armed
`requestAnimationFrame` loop enforces one inference frame in flight. When a raw result arrives, the
page:

1. releases the inference gate before doing any derived work;
2. stores the raw landmark array and its sequence;
3. calculates and retains the nine values immediately on the main thread;
4. updates secondary diagnostics and the Pixi preview.

Because the capture callback was armed before the result arrived, releasing the gate makes the
next animation-frame turn eligible to acquire fresh video. The fixed-cost inline calculation
finishes without a cross-thread round trip, restoring low output latency while retaining bounded
capture backpressure.

The visual dashboard is intentionally decoupled from calculation rate as described in design choice
0016. End-to-end browser coverage requires the calculation itself to remain below 10 milliseconds
under the deterministic test workload and verifies that diagnostic paints occur less often than raw
landmark results.
