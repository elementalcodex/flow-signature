# Natural session export contract

## Identifying a recording

Export session downloads the latest finalized recording as JSON. A reset retains
the previous result until another recording ends. Exercise settings belong to
the recording being exported. Identify the format before reading measurements.

| Recording | Envelope | Measurement interpretation |
| --- | --- | --- |
| Natural | `schemaVersion: 1`, `recordType: "natural-session"` | `metadata.typingMode: "natural"`, `metadata.measurementVersion: "natural-1.0.0"` |
| Historical Strict | Existing schema 1 session, no new discriminator required | Existing accepted/rejected attempts, results, errors and rhythm where present |
| Calibration | Existing schema 1 `calibration-run` with nested Strict sessions | `plan.measurementVersion`, session metadata and diagnostics retain `1.0.1` |

The schema number identifies the physical recording envelope. It cannot select
the measurement formulas on its own. Preserve unversioned or experimental
Natural recordings as historical evidence. Do not assign this version by
guessing from field names. The Natural validator rejects other formats.

## Record layout

| Field | Contents |
| --- | --- |
| `sourceText` | Original practice source when available, otherwise the generated text for a text-only exercise |
| `target` | Generated practice target including spaces |
| `buffer` | Actual retained characters with original case, including any unfinished text |
| `eventCount`, `events[]` | Number and ordered list of recorded physical keydown and keyup events |
| `strokes[]` | One row per physical press with original key, code, target position, expected character, `downMs` and nullable `upMs` |
| `attempts[]` | Accepted insertions with `attemptId`, `strokeId`, typed character, physical code, position, expected character, timestamp and nullable positional match |
| `edits[]` | Ordered insert, delete and backspace-noop records with before/after positions and insertion provenance |
| `completionAttempts[]` | Each recorded Enter with `strokeId`, `timestampMs` and `successful` |
| `metadata` | Measurement version, settings, optional exercise context, terminal status, reason, interruption flag, finishing timeout, quality, timing, natural measurements and physical features |

The practice application includes `exerciseType`, `exerciseId`, `exerciseVersion`,
`passageId`, generated `passage`, author, work, category, self-reported technique
and ISO start time where available. The recurring benchmark is
`opening-art-001` version `1.0.0`. Its version describes the exercise independently
of the measurement version. A low-level session can omit application context.

All physical timestamps use milliseconds relative to the first recorded
keydown. IDs start at one within a session. Text positions start at zero.
Array order resolves tied timestamps. Preserve the exported numeric precision.
Zero means measured zero. Null means unavailable or undefined.

## Validation

The controller validates the retained Natural snapshot before handing it to the
download serializer. For a JSON file already in memory, use the same entry point.

```js
import { validateNaturalSession } from "./natural-export.js";

const session = JSON.parse(jsonText);
validateNaturalSession(session);
```

Success returns true. Failure throws before download. Reject the recording and
retain the original for inspection. Validation does not correct submitted data.

1. Verify the version, mode and settings. Regenerate the target from source and
   compare it with the stored target and supplied passage context.
2. Replay the physical stream in timestamp order within recording bounds.
   Verify event positions and press context. Match releases by pending physical
   code and stroke ID. A keyup label can change when Shift is released.
   A fresh press of the same code supersedes a lost release. The earlier
   stroke keeps a null release.
3. Reconstruct each insertion and Backspace. Compare all attempt and edit
   fields, including IDs, original character case, timestamps, positional
   matching and removed insertion identity. Replay must reproduce the buffer.
4. Reevaluate each Enter against the buffer at that instant. Ready-state Enter
   produces no event. Only releases may follow successful Enter. Completed
   status requires success. Cancellation or interruption before success keeps
   partial evidence even if the buffer matches.
5. Verify missing-release counts, timeout flags and recording boundaries.
   Completion survives early termination during finishing. The timeout check
   allows one millionth of a millisecond for timestamp subtraction.
6. Recompute physical features, counts, timing and performance. Compare saved
   values including nulls. See [measurement definitions](natural-typing-mode.md#natural-measurements)
   for field names, formulas and units. Physical features use the existing
   paired-stroke analyzer. Positional differences carry no inferred error count.

## Examples

These compact projections omit arrays and shared fields. They illustrate the
values in complete files and are not standalone validator inputs. Each uses the
target `ab`, ignored capitalization and omitted punctuation.

| Evidence or measurement | Completed | Interrupted | Cancelled |
| --- | --- | --- | --- |
| Recorded actions, in ms | A at 0, x at 200, Backspace at 400, b at 1000, Enter at 1200 | a at 0, b at 500, blur at 900 | empty Backspace at 0, a at 100, Next at 300 |
| `status` | completed | interrupted | cancelled |
| `reason` | null | focus-lost | next-exercise |
| Final buffer | Ab | ab | a |
| N, C, B, D | 2, 3, 1, 1 | 2, 2, 0, 0 | 2, 1, 1, 0 |
| Recording duration, ms | 1250 with final release | 900 | 300 |
| Production duration, ms | 1000 | 500 | 0 |
| Completion / review, ms | 1200 / 200 | null / null | null / null |
| Extra presses / efficiency | 2 / 50% | null / null | null / null |
| Gross / net / completion WPM | 36 / 24 / 20 | null / null / null | null / null / null |

Without an insertion, production duration is null. A zero denominator makes
only the corresponding speed unavailable. No recording is created by cancelling
an untouched ready exercise.

## Limits

Consistency checks cannot authenticate a file, identify actual finger use,
recover lost releases or establish whether an entire internally consistent
stream was rewritten. A browser may deliver an ambiguous release for a reused
physical code. Context such as literary authorship and self-reported technique
is descriptive. Validation uses the supplied source and does not consult a
remote corpus. Native keyboard input is limited to the existing printable
ASCII, Shift, Backspace and Enter model. Arbitrary editing and paste are outside
this format. The file contains actual typed text, including deleted characters.
