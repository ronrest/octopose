# DESIGN CHOICE: 0016 - Decouple Face Mesh calculations from diagnostic paints

The Face Mesh Calc page derives nine values in less than one millisecond, yet its complete inference
cycle measured 10–15 milliseconds slower than the raw Face Mesh page with equivalent settings. The
calculation timer covered only arithmetic, so it did not explain the end-to-end regression.

## Attempted Approach and Issue

### Publish every diagnostic element for every inference result

The page originally queried nine dashboard rows and their meter/output descendants after every
worker result. It then assigned every native meter, output text, summary, and diagnostic data
attribute even when the displayed value had not changed. The sticky dashboard header also used a
large backdrop blur.

These JavaScript writes remained inexpensive enough that the calculation-only timer stayed below
one millisecond. However, they invalidated style, layout, paint, and compositing work at inference
rate. That deferred browser work can overlap or contend with MediaPipe's GPU delegate. A few
milliseconds of contention is also enough to miss the next animation-frame boundary, producing a
roughly 16.7-millisecond cycle increase on a 60 Hz display. A timer ending before browser paint
therefore substantially understated the effect.

### Move the calculations back to another worker

The arithmetic was not the bottleneck. Moving it off-thread reintroduced copying, scheduling, and
message latency without removing the dashboard's browser rendering cost.

## Choice Made

Keep raw landmarks and the latest typed calculated-value object at full inference rate, while
treating the visible calculated-value panel as diagnostics:

1. Resolve its meter and output elements once when the component mounts.
2. Keep only the newest pending visual frame and refresh the panel at no more than 10 Hz.
3. Write meter values, output values, and data attributes only when their displayed value changes.
4. Refresh rolling latency and cycle-timing text at no more than 4 Hz.
5. Use an opaque sticky header instead of a continuously recomposited backdrop blur.

Rest-pose capture, mirroring, stop, and reset actions still paint immediately. This preserves
responsive controls while keeping expression calculation and the retained typed values independent
from diagnostic rendering frequency.

The page also measures capture start N through capture start N+1. Its additive breakdown records
webcam snapshot preparation, model execution, landmark packing, worker/transfer overhead,
calculation, synchronous post-processing, and the remaining next-frame/pacing wait. The last
category makes missed animation-frame boundaries and deferred browser rendering visible even though
the browser does not provide a synchronous paint-completion timestamp.
