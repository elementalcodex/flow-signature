# Typing profiles for activity result v1

Phase 1I-C adds standalone adapters to the [common contract](activity-result-schema.md).
The common document describes the earlier 1I-B checkpoint. These modules have
no application hooks, export side effects or retention policy.

## One recording at a time

```js
import { createTypingResultFactory } from "./typing-activity-result.js";
import { validateTypingResult } from "./measurement-profiles.js";

const make = createTypingResultFactory(); // retain for producer lifetime
const attempt = {}; // retain for exactly one actual recording
const result = make(attempt, finalizedRecording);
validateTypingResult(JSON.parse(JSON.stringify(result)));
```

Use the finalized snapshot, including the enriched CalibrationRun callback
for calibration. Do not use a plan, run aggregate, scheduled slot or untouched
ready cancellation. Reusing a token with the same projected result returns
the same frozen instance. Conflicting projections throw. Different evidence
with an identical projection cannot be distinguished by the factory. Fresh
tokens, separate factories and reloads share no duplicate protection.
This is neither a migration tool nor a server authorization boundary.

Conversion checks recording evidence and projects an allowlist. The factory
checks the common contract before reserving identity. For parsed compact JSON
use validateTypingResult for both common and profile checks. It returns true
or throws. For an immutable copy after validation, use snapshotActivityResult
with typingDefinition(result.measurements.profile, result.conditions).
Compact validation can check relationships but cannot authenticate the producer
or reconstruct discarded evidence. All snippets assume ordinary JSON data.

## Version and content boundaries

| Profile | Profile version | Recording schema | Source measurement version |
| --- | --- | --- | --- |
| typing-natural | natural-1.0.0 | 1, natural-session | natural-1.0.0 |
| typing-strict | strict-v1-adapter-1.0.0 | 1, no recordType | null |
| typing-calibration | 1.0.1 | 1, enriched Strict trial | 1.0.1 |

The Strict adapter version identifies the projection of historical outputs.
There is no retroactive source version. The earliest supported Strict format
is the explicit terminal lifecycle from Phase 1C, including event-only v1
before stroke IDs. Earlier exports without status and quality are rejected.
No terminal state is inferred from progress alone. Modern Strict recordings
must have linked attempts and strokes. Replay uses the original engine and
recorder to check progress, release context, counts, accuracy and timing.
The Strict timeout setting was not serialized. Only the controller's possible
1 to 10000 ms integer range and the available boundary evidence can be checked.
The adapter validates consumed data, without certifying unrelated research
summaries. Natural uses the existing full export validator.

The current registry is opening-benchmark.js, passages.json and calibration.json.
Only known IDs and matching source targets are accepted. Keep historical
registries available before changing those assets. JSON module imports use
relative paths and require a runtime supporting import attributes and JSON MIME.
Opening has its own version. Ocean and literary exercises use explicit passage
references inheriting the exercise version, currently null. The literary array
has no published collection ID or version. No author or title becomes an ID.
Context does not assert that a passage was unfamiliar. Unknown historical
capitalization and punctuation are recorded together as "unknown" and checked
against the stored legacy passage. Only historical Strict Ocean and literary
exercises allow this pair. The opening benchmark always requires explicit
capitalization and punctuation settings. Practice technique is a declaration only.

Calibration uses the corpus ID and version as collection identity. Trial
exercise versions remain null. Group, technique and its source, run ID,
actual presentation order, repetition, and ordering method are preserved.
Sequential seed null maps to the controlled category "none". Randomized
seeds are unsigned 32-bit integers including zero. A trial cannot certify the
whole schedule. Technique labels provide no observation of finger use.

Activity versions and absent UTC boundaries remain null. recordedAt is
construction time. No wall time is calculated from monotonic measurements.
Completed results use measured, other terminal statuses use null completion
method and carry a controlled reason. Missing releases and release timeout
are independent of successful typing. Unrecognized incomplete reasons fail
validation rather than passing free text through.

For completed compact results with both release-timeout and missing-releases,
recording duration must exceed Natural completion duration or Strict/calibration
typing duration by at least 1 ms, allowing 0.000001 ms for clock subtraction
roundoff. This is the controller's minimum timeout. The difference can also
include time before typing, so it cannot identify the configured timeout.
Missing releases alone impose no minimum gap.

## Static hosting

Both practice and calibration import this profile module at startup. Each
page therefore requires **both** `passages.json` and `calibration.json` in
the application directory, even when only one corpus is in use. Preserve the
relative paths of all modules and assets. Serve JSON as `application/json`
and JavaScript modules as `text/javascript` over HTTPS (loopback HTTP for
local testing). Use a modern browser with JSON module import attributes,
`structuredClone` and secure-context `crypto.randomUUID()`. Missing assets,
HTML fallback responses or incorrect MIME types can prevent initialization.

The browser's optional site-root `/favicon.ico` request may return 404.
Providing a site icon remains a cosmetic deployment refinement.

## Measurement rules

All durations are milliseconds, counts are integers, percentages use 0 to
100 and speeds are words per minute. Display rounding is never applied.
Physical recording duration includes the available release tail.

- Natural copies validated counts and durations. For target N, insertions C,
  Backspaces B including no-ops and effective deletions D, counted presses
  are C+B. On completion C-D=N, extra presses are D+B and efficiency is
  100*N/(C+B). Gross and net speeds use 12000*C and 12000*N divided by
  production duration respectively. Completion speed uses 12000*N divided
  by completion duration. Production spans first insertion through last
  effective edit. Review ends at successful Enter. Their sum is completion
  duration within floating point tolerance. Interrupted and cancelled trials
  retain counts and observed production. Official speeds, extra presses,
  efficiency, review and completion durations are null with incomplete.
- Strict and calibration retain partial as well as completed measurements.
  Accuracy is correct attempts divided by total attempts times 100. WPM is
  accepted characters divided by five and by elapsed typing minutes, in
  legacy arithmetic order. Timing ends on the last accepted character or
  interruption/cancellation. No attempts means unavailable typing duration,
  accuracy and WPM. At zero duration the historical numeric speed fallback
  stays in the export and becomes null with unavailable in the compact result.
  Zero accepted characters over positive time gives measured zero WPM.
- Calibration checks the existing error and diagnostic analyzer outputs.
  For each of SFO and DFO, overlap percent is 100 times positive overlap
  count divided by its own eligible count. Zero eligibility gives unavailable.
  Positive eligibility with no overlap gives zero. Repeated physical keys
  do not contribute to either denominator. See the calibration laboratory
  documentation for eligibility and conventional finger mappings.

No accuracy is derived from efficiency. No student identity, text, strokes,
edit history, research details, observation streams, skill state or reward
accounting are projected. Future versioned observation extraction would need
the validated evidence before disposal. Nothing here changes that boundary.

## Deterministic examples

These synthetic examples use the same fixtures as the regression tests.

### Natural opening

```json
{
  "activity": {
    "id": "typing-practice",
    "version": null
  },
  "exercise": {
    "id": "opening-art-001",
    "version": "1.0.0"
  },
  "startedAt": "2026-01-01T12:00:00Z",
  "endedAt": null,
  "status": "completed",
  "completionMethod": "measured",
  "conditions": {
    "context": "opening-benchmark",
    "typingMode": "natural",
    "technique": "unknown",
    "capitalization": "ignored",
    "punctuation": "omitted"
  },
  "source": {
    "schemaVersion": 1,
    "measurementVersion": "natural-1.0.0"
  },
  "measurements": {
    "profile": "typing-natural",
    "version": "natural-1.0.0",
    "values": {
      "targetCharacterCount": 30,
      "characterInsertionCount": 30,
      "backspaceCount": 0,
      "effectiveDeletionCount": 0,
      "countedKeyPresses": 30,
      "extraKeyPresses": 0,
      "keystrokeEfficiencyPercent": 100,
      "grossProductionWpm": 124.13793103448276,
      "netProductionWpm": 124.13793103448276,
      "completionWpm": 120,
      "recordingDurationMs": 3050,
      "productionDurationMs": 2900,
      "completionDurationMs": 3000,
      "reviewDurationMs": 100
    },
    "missing": {}
  },
  "recordType": "activity-result",
  "schemaVersion": 1,
  "resultId": "00000000-0000-4000-8000-000000000001",
  "recordedAt": "2026-01-01T12:01:00Z"
}
```

### Historical Strict Ocean

```json
{
  "activity": {
    "id": "typing-practice",
    "version": null
  },
  "exercise": {
    "id": "ocean-001",
    "version": null,
    "contentRef": {
      "passageId": "ocean-001"
    }
  },
  "startedAt": null,
  "endedAt": null,
  "status": "completed",
  "completionMethod": "measured",
  "conditions": {
    "context": "ocean-benchmark",
    "typingMode": "strict",
    "technique": "unknown",
    "capitalization": "unknown",
    "punctuation": "unknown"
  },
  "source": {
    "schemaVersion": 1,
    "measurementVersion": null
  },
  "measurements": {
    "profile": "typing-strict",
    "version": "strict-v1-adapter-1.0.0",
    "values": {
      "recordingDurationMs": 6750,
      "typingDurationMs": 6700,
      "targetCharacterCount": 67,
      "totalAttempts": 68,
      "correctAttempts": 67,
      "accuracy": 98.52941176470588,
      "wpm": 120
    },
    "missing": {}
  },
  "recordType": "activity-result",
  "schemaVersion": 1,
  "resultId": "00000000-0000-4000-8000-000000000002",
  "recordedAt": "2026-01-01T12:01:00Z"
}
```

### Individual calibration trial

```json
{
  "activity": {
    "id": "typing-calibration",
    "version": null
  },
  "exercise": {
    "id": "A1",
    "version": null,
    "contentRef": {
      "collectionId": "flow-calibration-lab",
      "collectionVersion": "1.0.0"
    }
  },
  "startedAt": "2026-01-01T12:00:00Z",
  "endedAt": null,
  "status": "completed",
  "completionMethod": "measured",
  "conditions": {
    "typingMode": "strict",
    "group": "A",
    "technique": "Conventional touch typing",
    "techniqueSource": "instructed-or-self-reported",
    "repetition": 1,
    "order": "sequential",
    "seed": "none"
  },
  "source": {
    "schemaVersion": 1,
    "measurementVersion": "1.0.1"
  },
  "measurements": {
    "profile": "typing-calibration",
    "version": "1.0.1",
    "values": {
      "recordingDurationMs": 1550,
      "typingDurationMs": 1500,
      "targetCharacterCount": 16,
      "totalAttempts": 16,
      "correctAttempts": 16,
      "accuracy": 100,
      "wpm": 128,
      "sfoEligibleCount": 15,
      "sfoOverlapCount": 1,
      "sfoOverlapPercent": 6.666666666666667,
      "dfoEligibleCount": 0,
      "dfoOverlapCount": 0,
      "dfoOverlapPercent": null
    },
    "missing": {
      "dfoOverlapPercent": "unavailable"
    }
  },
  "runId": "00000000-0000-4000-8000-000000000100",
  "presentationOrder": 1,
  "recordType": "activity-result",
  "schemaVersion": 1,
  "resultId": "00000000-0000-4000-8000-000000000003",
  "recordedAt": "2026-01-01T12:01:00Z"
}
```
