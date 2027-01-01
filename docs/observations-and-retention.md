# Observation v1 and evidence retention

Phase 1I-E supplies an independent data contract and a read-only policy audit.
Neither module is loaded by the application. There is no extractor, model,
automatic release, storage service or change to the [page lifecycle](result-finalization.md).

## Independent lifecycles

| Information | Purpose and lifetime |
| --- | --- |
| Detailed evidence | Recorded events, attempts, edits, timing and diagnostics. Required for research replay, validation, future derivations and pending recovery. |
| Activity result | Immutable compact record of one terminal attempt, independently retained in page memory. An interruption remains an interruption. |
| Statistical observation | Independently versioned, immutable input for a particular analysis. Only synthetic examples exist. Retention and access require a separate decision. |
| Skill model | Future evolving state derived from accepted observations, independently versioned and replaceable. No model state belongs in the preceding records. |

Student identity binding, educational progress, access authorization and any
reward ledger require separate policies. A result or observation confers no
entitlement. No account, raw text, finger-use claim, model or reward field is
permitted in the observation. Code sequences and ordered timings may still
reveal content or behavioral patterns. Minimize them and restrict access as
sensitive data, even when no account ID is present.

## Statistical observation contract

See [seven synthetic fixtures](../tests/fixtures/observations.json) bound to
the first [example result](typing-activity-results.md). The values illustrate
record shapes independently. They were not extracted from a recording and
do not claim correspondence with actual key events.

```js
import { snapshotObservation, snapshotObservationBatch, observationKey }
    from "./statistical-observation.js";

const observation = snapshotObservation(record, independentlyResolvedResult);
const key = observationKey(observation, independentlyResolvedResult);
const batch = snapshotObservationBatch(recordsForOneResult, independentlyResolvedResult);
```

The functions throw on invalid input. Snapshots are independent frozen trees.
Validate again after JSON transport. The source is a separately validated
typing result. Resolve conditions through sourceResultId, including activity,
exercise and content versions, benchmark context, typing mode, case and
punctuation rules, technique, presentation context, lifecycle status,
measurement profile and source quality. Preserve unknowns. Do not combine
different conditions or interrupted and complete exposures by default.
A future registry must retain old source versions and define any new profiles.

| Required field | Definition |
| --- | --- |
| recordType, schemaVersion | statistical-observation, integer 1 |
| sourceResultId | Exact ID of the supplied valid result |
| extractorId, extractionVersion | Stable method ID and opaque independent version token. Change the version when definitions, inclusion rules, layout mapping or segmentation change. |
| subject | See below. Each subject represents one series within one source. |
| metric, unit | Controlled pair from the table below |
| format | aggregate or ordered |
| eligibleCount | Opportunities meeting the method's inclusion criteria before loss of required evidence |
| sampleCount | Usable observations, from zero through eligibleCount |
| overlapCount | Number of strictly positive observed overlaps for overlap series, otherwise null |
| qualityFlags | Distinct subset of missing-releases, ambiguous-input and partial-coverage. The last is required exactly when sampleCount is smaller than eligibleCount. |
| values | Exactly one of the two payloads below |

Physical subjects carry level and an ordered codes array of physical keyboard
codes. Key, bigram, trigram and sequence use lowercase level names and lengths
1, 2, 3 and 4 or more respectively. Repetitions and direction matter. The
v1 allowlist includes letters, numbers, whitespace, Shift, punctuation,
international and keypad codes. Extend deliberately for new input devices.
The code alone does not identify the resulting logical character, keyboard
layout or actual finger used. Conventional mappings are instructional.

Word and passage subjects carry level and id. Use a registry token for a word
or curriculum unit, never free text. Passage id equals the source exercise ID.
Use source content references for work order. A passage-level observation
does not certify completion of a story. Future word lists, drills, repeated
home-row patterns, literature, news and code can share this structure.
Define tokenization, shift treatment, whitespace, case, repetitions and any
code-specific segmentation in each approved extractor. Do not assume prose
word boundaries for programming exercises.

| Metric | Subject | Unit and range |
| --- | --- | --- |
| dwell | key | ms, nonnegative press-to-release |
| flight | bigram | ms, signed release-to-next-press |
| overlap | bigram | ms, nonnegative simultaneous depression including measured zeros |
| duration | bigram through sequence, word or passage | ms, nonnegative interval with endpoints specified by extractor version |
| backspaces | any | count of observed Backspace presses per defined opportunity, without inferring intent |

For overlap, use the intersection of paired press intervals. A missing release
is not a measured zero. The observation counts do not redefine existing
calibration SFO or DFO. Partial coverage must remain explicit. No natural
typing transition is assumed clean.

Aggregate values contain mean and m2. M2 is the sum of squared deviations
from the mean in squared units. Both are null for zero samples. One sample
requires zero M2. Sample variance is M2 divided by n minus one for n above
one. Validation checks finite values, necessary moment bounds, count totals,
integer consistency and overlap count constraints. It cannot prove that an
aggregate came from a particular recording. Count and moment summaries can
support pooled online statistics and models for which they are sufficient.

Ordered values are an array of exactly sampleCount objects with ordinal and
value. Ordinals are positive, strictly increasing source-local positions
defined by the extractor. Gaps are allowed. They are not timestamps. Use
these records for order-sensitive updates where sequence is sufficient.
Time-dependent filters may need separate elapsed-time information and a
future contract revision. Aggregates cannot recover chronology. No filter,
parameter, probability model or adaptive rule is selected here.

### Identity and duplicate processing

The canonical JSON tuple contains schema version, source result ID, extractor
ID, extraction version, ordered subject identity and metric. Values and format
are excluded so a changed payload or aggregate and ordered copies cannot
be counted as separate observations. One nonempty batch per source rejects
duplicate keys. A consumer must choose one representation per key, partition
by extraction version and avoid combining overlapping summaries or multiple
versions of the same evidence. No cross-batch ledger exists. Future consumers
must record application of each key atomically with each model revision's
update and reject conflicting redelivery. Reprocessing under a new version
needs explicit replacement or rebuild policy.

## Read-only retention audit

```js
import { assessRetention } from "./evidence-retention.js";
const plan = { derivations: ["timing-v1"], handoffs: ["processing-v1"] };
const audit = assessRetention("classroom", {
    evidenceValidated: true,
    construction: "succeeded",
    result,
    receipts: {
        sourceResultId: result.resultId,
        derivations: ["timing-v1"],
        handoffs: []
    }
}, plan);
```

This hypothetical handoff remains outstanding. Every assessment returns
retainEvidence true and canRelease false or rejects invalid input. The
disposal-disabled blocker always remains. No code removes evidence.

- Classroom practice retains all existing detailed recordings. A future
  release decision requires successful evidence validation, successful
  result construction, the full trusted versioned processing plan, explicit
  completion of every required observation derivation and confirmation of
  every required processing or retention handoff for the same result.
- Research practice preserves existing detailed session export and latest
  snapshot behavior. Calibration preserves run history and trial exports.
  Both have an additional research hold. A classroom release policy cannot
  authorize their disposal. Separate research retention approval is required.
- Pending or failed construction retains recovery evidence and its original
  attempt token. A retry must succeed before further processing can qualify.
  A missing plan, wrong source or missing receipt cannot satisfy the audit.
  Explicit empty requirement arrays differ from an unknown plan.
- The plan and state are hypothetical trusted application inputs. Receipt
  IDs must identify versioned obligations. Source matching checks consistency
  only. Future systems must verify authorization, provenance, durable handoff
  and any retention holds independently. No caller-provided flag is authority.

Page closure, reload and normal research snapshot replacement retain their
existing limitations. No durability guarantee is implied. The application
does not call the audit or derive observations during finalization.
