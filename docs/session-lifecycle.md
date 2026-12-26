# Flow Signature session lifecycle

Each exercise starts in `ready`. The controller accepts a character or Shift to start
`recording`. The first character attempt, including an error, enters `typing`.
On the final correct press the engine freezes typing time and the controller enters
`finishing`. Only outstanding releases can be recorded from that point.

The default release window is **1,000 ms** after the final correct press. This gives
held keys time to release while limiting the wait for a lost event to one second.
It is an operational choice, not a measure of typing ability. Configure it with
`new SessionController(text, { finishingTimeoutMs: 1500 })`. The allowed range
is 1–10,000 whole milliseconds. The first of these events completes the recording:

- All outstanding keys release before the deadline.
- Focus is lost or the user advances while finishing.
- The deadline is reached. A throttled browser can delay the display update.
  Recording time is capped at the deadline and releases at or after it are ignored.

All three paths preserve `completed` results and the literary reveal. No releases
are synthesized. Version 1 metadata adds `status`, `reason` and `quality`.
The quality fields are `completeEventPairs`, `unmatchedKeydowns` and
`finishingTimedOut`. Timing analysis still uses only paired strokes.

During recording or typing, focus loss produces `interrupted`. Choosing Next passage
produces `cancelled`. Only interruption sets the legacy `interrupted` flag.
Check `metadata.status === "completed"` for successful completion.
If only Shift was recorded, typing measurements remain null. Cancelling a ready
exercise creates no recording and leaves the previous result intact.

Terminal sessions ignore further input. Only a terminal session can reset to
a new ready exercise. The latest finalized recording remains in memory independently
until another recording ends or the page is unloaded. Export previous session
is available while ready. Export is disabled during active input to avoid blur.
Disposing the controller clears its finishing timer and prevents reset.

Run `node --test` from the repository root to verify the lifecycle and timing rules.
