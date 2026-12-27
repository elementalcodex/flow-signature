# Structured keyboard records in session export v1

The v1 envelope, metadata, nullable timing fields, raw event fields and feature
formulas are retained. New recordings add `events[].strokeId`, `strokes` and
`attempts`. Older exports can lack all three. Consumers with strict property
allowlists should accept the additions. See [session lifecycle](session-lifecycle.md)
for completion and quality rules.

## Events and strokes

Each recorded non-repeat keydown starts a stroke. Its positive integer
`strokeId` starts at 1 and increases in press order within the recording.
A matching keyup has the same ID. Scope IDs to the containing session, even
when two exercises use the same passage. Event order remains delivery order.
`eventCount` counts recorded events, including keyups, not strokes or attempts.

Each entry in the top-level `strokes` array represents one recorded press,
including those without a release. Fields are:

| Field | Meaning |
| --- | --- |
| strokeId | Local join key shared with raw events and any character attempt |
| key | Logical key at press, including case |
| code | Physical keyboard code supplied by the browser |
| position | Zero-based passage index before processing the press |
| expected | Target character at that index, or null when unavailable |
| downMs | Keydown timestamp relative to the first recorded event |
| upMs | Matching keyup timestamp on the same timeline, or null if missing |

Both raw events now carry the **press** position and expected character.
Previously a release could reflect the cursor after subsequent typing.
Each event retains its own logical key and Shift state, which may change
between press and release. Overlap and reversed release order are valid.
Zero is a measured timestamp. All measurement times use the Phase 1B clock
in milliseconds, including fractions.

## Character attempts

The top-level `attempts` array contains one entry per character evaluated by
the typing engine, in evaluation order. The controller passes the engine's
boolean decision to the recorder immediately after each character keydown.
Recording raw events alone without engine decisions does not generate attempts.

| Field | Meaning |
| --- | --- |
| attemptId | Positive integer starting at 1 per recording, increasing per attempt |
| strokeId | Reference to the originating press, independent of release availability |
| position | Zero-based target index before the attempt |
| expected | Target character from the press |
| typed | Entered logical character, preserving case, spaces and punctuation |
| code | Browser physical key code for the press |
| timestampMs | Same value as the originating stroke's downMs |
| correct | Strict typing engine decision, including false for rejected input |

Errors and retries each have their own IDs and share the same target index
until success. Shift and in-session Backspace can have strokes without attempts.
Other unsupported keys, shortcuts and auto-repeat are filtered before evaluation.
The underlying records do not identify fingers. See [measurement definitions](measurement-definitions.md)
for the error and rhythm summaries derived from them during finalization.

## Pairing limits

The recorder matches releases to the current outstanding press by physical code.
A new non-repeat press of the same code supersedes a missing release. The older
stroke retains null upMs. Unmatched or duplicate releases, releases without a
usable code and releases after finalization do not add events. The existing
deadline still applies. No inferred releases are added. Unpaired presses count
toward metadata.quality.unmatchedKeydowns and keep their attempts. Only complete
pairs contribute to keystroke timing features. The analyzer pairs by ID and
checks the physical code, falling back to code for legacy events without IDs.

Reset clears pending presses. If an old release arrives after a new press of
the same code, a strictly earlier finite DOM event.timeStamp than the new
keydown identifies a stale release within the same page. It is ignored without
consuming the new press. This comparison uses only the two browser timestamps,
never the recording clock. DOM timestamps are not exported.

Browsers supply no shared physical stroke token. Missing, equal or rounded
timestamps, or a release created after the new press, can leave the source
ambiguous. In those cases the next eligible same-code release pairs with the
current press. Discarding the first such release after every reset could lose
a genuine release. Session-local IDs cannot resolve this uncertainty.
