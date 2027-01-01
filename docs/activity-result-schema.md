# Activity result contract v1

An activity result describes one terminal attempt. This contract is independent
of the existing research recording formats. Phase 1I-B originally supplied
only the common contract. Phase 1I-C added [typing profiles and adapters](typing-activity-results.md).
Since Phase 1I-D, practice and calibration generate these records during
[page-local finalization](result-finalization.md).

## Construction and validation

The following synthetic example illustrates the common contract. The
definition is trusted application configuration, supplied separately. Never
load a definition from the same untrusted submission it is supposed to check.

```js
import { createActivityResultFactory, snapshotActivityResult } from "./activity-result.js";
import { validateActivityResult } from "./activity-result-validator.js";

const definition = {
    activityId: "example",
    profile: "example-timed",
    version: "2.0.0",
    conditions: { assisted: [true, false] },
    metrics: {
        moves: { type: "count" },
        elapsed: { type: "durationMs", completionOnly: true, allowMissing: ["unavailable"] }
    },
    outcome: { solved: [true, false] },
    reasons: { interrupted: ["focus-lost"], cancelled: ["user-cancelled"] },
    qualityFlags: ["partial-evidence"]
};

const finalize = createActivityResultFactory();
const attempt = {};
const draft = {
    activity: { id: "example", version: "1.0.0" },
    exercise: { id: "challenge-7", version: "1.1.0" },
    startedAt: "2026-01-01T12:00:00Z",
    endedAt: "2026-01-01T12:00:05Z",
    status: "completed",
    completionMethod: "measured",
    conditions: { assisted: false },
    measurements: {
        profile: "example-timed",
        version: "2.0.0",
        values: { moves: 4, elapsed: 5000 },
        missing: {},
        outcome: { solved: false }
    }
};
const result = finalize(attempt, draft, definition);
const parsed = JSON.parse(JSON.stringify(result));
validateActivityResult(parsed, definition);
const copy = snapshotActivityResult(parsed, definition);
```

Validation returns true or throws. It neither normalizes nor repairs a record.
Snapshotting validates, clones and recursively freezes the copy. Inputs remain
untouched. JSON transfer loses JavaScript freezing, so snapshot again at the
receiving boundary. Use ordinary JSON data objects. Extra fields, getters,
hidden properties, symbols, unexpected arrays and nonfinite numbers are invalid.

## Identity and creation boundary

Use one factory per producer lifetime and one stable opaque object per attempt.
Retain the same object through duplicate terminal callbacks. A fresh exercise
retry needs a fresh token, even for identical content. A mutable controller
reused for many exercises is unsuitable as the token.

The factory supplies four required fields which drafts cannot set.

| Field | Rule |
| --- | --- |
| recordType | `activity-result` |
| schemaVersion | Integer 1, independent of recording and measurement versions |
| resultId | Lowercase UUID v4 generated once on successful construction |
| recordedAt | UTC time the compact record was first constructed |

Default providers are `crypto.randomUUID()` and `new Date().toISOString()`.
Tests can inject synchronous `newId` and `now` functions. Reentrant construction
is rejected. A failed construction consumes no reservation. A WeakMap binds
the attempt token to its first valid result. A structurally equal retry returns
that same frozen instance, ignoring object key order. A changed retry throws.
A set of issued IDs rejects reuse for a different attempt in that factory.
It grows by one ID per successful attempt for the lifetime of the factory.

Neither imported snapshots nor new tokens are automatically matched to earlier
attempts. Reuse the original result and ID for delivery retries. No deduplication
survives reload, spans producers, or proves server acceptance. Historical import
identity and durable idempotency require separate future policies.

The current integration captures the finalized snapshot and attempt token
before reset or disposal. Calibration uses the diagnostic-enriched callback.
Scheduling an exercise, displaying it or cancelling an untouched ready screen
does not generate an observation.

## Required draft fields

- `activity` and `exercise` each require `id` and `version`. IDs are stable
  registry keys. Versions are opaque identifiers with exact comparison.
  Unknown historical versions use explicit null. Identifiers and non-null
  versions contain 1–128 ASCII characters starting with a letter or digit,
  followed by letters, digits, periods, underscores, colons or hyphens.
- `startedAt` and `endedAt` are UTC strings or explicit null when unknown.
  All UTC fields use YYYY-MM-DDTHH:mm:ss with optional one to three fractional
  digits and a final Z. Known boundaries must be ordered and no later than
  recordedAt. Equal instants are allowed. Never infer an unknown UTC boundary
  from a monotonic duration or use wall time to recalculate performance.
- `status`, `completionMethod`, `conditions` and `measurements` follow the table.

| Status | Completion method | Measurements |
| --- | --- | --- |
| completed | measured | Versioned profile, objective may be unsuccessful |
| completed | teacher-verified or self-acknowledged | null, with empty conditions |
| interrupted or cancelled | null | Profile with available partial evidence |

For example, manual completion can use the same identity and timestamp fields
with `completionMethod: "teacher-verified"`, `status: "completed"`,
`conditions: {}` and `measurements: null`. Manual records cannot carry source
measurements or quality flags. The method records a claim. It proves no teacher
identity, authorization, skill, or reward eligibility. Later verification of an
existing result belongs in a separately authorized attestation.

## Optional content and run context

Exercise may include a nonempty `contentRef`. For an exercise whose ID is
`story-p3` and version is `1.0.0`, this example references the same passage.

```json
{
  "collectionId": "fables",
  "collectionVersion": "2.0.0",
  "workId": "story",
  "workVersion": "1.2.0",
  "passageId": "story-p3",
  "sequencePosition": 3
}
```

- Each referenced collection, work or passage requires its ID and version.
  Unknown versions can be null. A version without the matching ID is invalid.
- The only inheritance rule applies when an explicit passageId exactly equals
  exercise.id. An omitted passageVersion then inherits exercise.version,
  including null. An explicit version must equal it. The serialized reference
  is preserved as supplied. Omitting passageId means no passage reference.
- A different passageId always requires its own passageVersion. No collection
  or work version is inherited. A one-based safe integer sequencePosition
  requires an explicit passageId, workId and a known non-null workVersion.
- Registry membership, historical difficulty classification, work length and
  full-work progression are external responsibilities. An individual passage
  result cannot establish completion of an entire work.

Optional `runId` uses the UUID v4 form. Optional `presentationOrder` is a
positive safe integer requiring runId. It represents actual presentations
including retries. `reason` is optional only on incomplete records and must
belong to the definition's per-status list. Optional `qualityFlags` is a
nonempty array of distinct allowed tokens. Optional `source` contains only
positive integer schemaVersion and measurementVersion (token or null), preserving
historical provenance separately from the adapter's version.

## Measurement rules

The caller supplies the exact activity ID, profile ID and measurement version
binding. Definitions must use public field names and controlled category values.
The common validator checks shape and primitive domains. Activity adapters must
check formulas, activity-specific combinations and registry membership.

- Conditions and optional outcome schemas enumerate every permitted field and
  its allowed scalar values (strings, finite numbers or booleans). Declared
  fields are required. A declared outcome applies only to completed measured
  results. Outcome-only activities may declare empty metrics. At least one
  metric or outcome field must be defined.
- Every declared metric appears in `values`. Types are `number` (finite),
  `count` (nonnegative safe integer), `durationMs` (nonnegative, fractional
  allowed), or `percent` (0 to 100 inclusive). The profile specifies units and
  semantics. Zero is an actual value and never receives a missing reason.
- `missing` is required, even when empty. A null value requires its own reason.
  Explicitly allowed `unavailable` means undefined or insufficient evidence.
  Explicitly allowed `unmeasured` means intentionally not collected.
  A completionOnly metric on interruption or cancellation must be null with
  `incomplete`, regardless of other missing allowances. No other use of
  `incomplete` is valid. A field outside the definition must be omitted.
- Existing Natural efficiency, Strict accuracy and calibration diagnostics
  retain independent meanings. The typing profiles define the production
  mappings and conversion rules separately from this common contract.

## Separation and future observation boundary

Never place personal identifiers, raw answers, typed text, event streams,
statistical observations, skill estimates, AIX entries or authorization claims
in the portable result's identifiers or category definitions. The schema rejects
extra fields but cannot determine what a producer encoded inside a valid token.

Future approved observation extractors should consume validated evidence before
its disposal. Each observation should reference the result ID and an independent
extraction version. Aggregate counts and timing summaries may support online
statistics. Order-dependent models may need separate chronological observations.
Preserve those only when justified. Confirm the required processing handoff
before applying retention policy. Model state, account binding, verification,
portfolio membership and reward decisions remain separate. No extraction,
storage, retention change or statistical model is implemented here.
