# Page-local typing results

Phase 1I-D connects the [typing adapters](typing-activity-results.md) and
[common contract](activity-result-schema.md) to practice and calibration.
The earlier documents describe their standalone checkpoints.

## Inspect the running page

In the developer console on regular practice or research practice, use

```js
const api = await import("./app.js");
```

On the Calibration Laboratory page use its own module instead.

```js
const api = await import("./calibration-lab.js");
```

Use the exact module URL already loaded by the current page. A cache-busting
query would execute another module instance and register additional listeners.

```js
const results = api.getActivityResults();
console.table(results.map(r => [r.resultId, r.exercise.id, r.status]));
JSON.stringify(results.at(-1));
api.getResultFailures();
```

Each read returns a new frozen array of independently deep-frozen results in
terminal order. A previous array remains unchanged. Only successful results
are listed. Reading, serializing and using existing research download buttons
leave identities and counts unchanged. Practice retains its separate
getClassroomRecording(index) accessor for copies of classroom evidence.

## Terminal boundary

- Each page keeps one factory. Each transition to recording creates a fresh
  opaque token. Display, ready Enter, settings changes and untouched cancellation
  allocate no result. An exercise retry or a repeated calibration presentation
  that starts recording gets a new token.
- Practice and calibration already observe startedAt in first-input metadata.
  The controller observes endedAt on terminal transition before analysis,
  including finishing releases or timeout. It can occur later than the final
  edit, successful Enter or monotonic timeout deadline. A throwing terminal
  clock logs an error and leaves endedAt null. Performance still uses only
  monotonic time. The factory observes recordedAt at construction.
- The controller retains its research snapshot. It delivers a separate copy
  to the recording hook before UI finalization. Classroom recording retention
  precedes conversion. Calibration attaches diagnostics and retains the
  trial in run history before conversion. Only the temporary adapter input
  includes the new UTC end boundary. Research schemas stay unchanged.
- The hook runs even when disposal suppresses the UI callback. Completed,
  interrupted and cancelled recordings follow the same path. Normal page
  advancement remains synchronous. Disposing an untouched controller creates
  no entry. Page unload can destroy all page memory.

## Failures and retries

A construction failure logs a console error with a zero-based slot index.
Practice, research export and advancement continue. A pending slot retains
the attempt token, terminal UTC and an independent recording copy. If cloning
itself fails, the original controller-delivered snapshot stays pending.
Use the index reported by getResultFailures, never a filtered result offset.

```js
const failure = api.getResultFailures()[0];
if (failure) api.retryActivityResult(failure.index);
```

Retry is explicit. Another failure returns null and preserves the pending
slot. A successful retry fills the original position and releases the retry
copy. Further requests return the same result. Unknown slots throw. The
page checks the attempt token before conversion, including during construction.
The common factory checks issued IDs. Neither guard spans page lifetimes.
Persistent invalid evidence or clock inconsistencies require investigation.
No evidence is repaired, no new educational attempt is fabricated, and there
is no durable queue. An unexpected hook exception is logged separately so
UI finalization can continue. Only failures inside capture have retry slots.

## Future observation boundary

Future approved observation extractors would consume validated detailed
evidence while it is available, associate independently versioned observations
with the successful result ID, and confirm processing before any future
retention change. Compact results alone cannot reconstruct physical timing
or edit order. This integration performs no extraction, modeling, persistence
or evidence disposal.
