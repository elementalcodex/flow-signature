# Natural typing evidence

## Exercise settings

Pass the generated practice passage directly to the engine. A second argument to
`new NaturalTypingEngine(passage, settings)` replaces the passage's settings.
Missing options then take beginner defaults. Partial overrides can therefore
change exercise conditions.

For recorded practice, use one history per exercise. It owns the engine and
passes the generated passage directly. Read the buffer and current position
through the history so each edit is applied exactly once.

```js
const practice = createPracticePassage(source, settings);
const history = new EditHistory(practice);
```

## Recording contract

Call `history.record(press)` once per newly recorded event from the same session.
Use the recorder event's relative millisecond `timestamp`, not the DOM event's
`timeStamp` or the absolute clock value returned by the recorder. Supply the
pre-edit position and expected character when recording a physical press.
Never reuse the previous event when the recorder ignores an input.

Only non-repeat printable ASCII keydowns and Backspace create edits. Other events
return `null`. Physical evidence stays in the recorder. Natural attempts live
in `history.attempts` separately from Strict Mode's rejected-attempt semantics.
The controller handles lifecycle and completion. See the
[Natural session export contract](natural-export.md) for versioning and validation.

## Controller lifecycle

Pass the result of `createPracticePassage(source, settings)` directly to
`new SessionController(practice)` or `controller.reset(practice)`.
The controller selects Natural Mode only for explicit natural passage settings.
Plain target strings retain automatic Strict Mode completion. The Natural Mode
`engine` view exposes the passage, buffer, position, expected character and
match state. Route edits through controller key events.

Enter in ready is ignored. It leaves settings unlocked and creates no physical
event or completion attempt. Shift, Backspace or an insertion starts recording.
Once recording starts, unsuccessful Enter presses are recorded separately.
The first insertion starts typing.
For Natural Mode, `keyDown` returns true for an insertion, a boolean success
flag for Enter, null for Shift or Backspace and undefined for ignored input.
An exact match remains editable until successful Enter. Failed requests leave
the buffer and clock unchanged. Each request links to its physical stroke
through `completionAttempts` with `strokeId`, `timestampMs` and `successful`.

Successful Enter locks editing. Outstanding releases, including Enter, can
still arrive during finishing. The shared timeout defaults to 1,000 ms.
Interruption or cancellation before success preserves unfinished recordings.
After success, ending early preserves completion and reports missing pairs.

Natural snapshots retain the generated target, final buffer, attempts, edits,
completion attempts, physical events and strokes. Timing fields
`firstInsertionMs`, `lastEffectiveEditMs` and `successfulEnterMs` are relative
to recording start and remain null until observed. Effective edits include
deletions and exclude empty Backspaces. Recording duration includes the release
tail. Strict error and rhythm analyses do not run on Natural attempts.

## Natural measurements

`analyzeNaturalMeasurements(session)` reads finalized evidence without changing
it. The controller stores durations in `metadata.timing` and the following
counts and performance fields in `metadata.natural`. Calculations retain
JavaScript number precision. Round only for display.

| Field | Definition |
| --- | --- |
| targetCharacterCount (N) | Generated target length including spaces |
| characterInsertionCount (C) | All insert edits, including deleted characters |
| backspaceCount (B) | All delete and backspace-noop edits |
| effectiveDeletionCount (D) | Delete edits only |
| countedKeyPresses | C + B |
| extraKeyPresses | C + B − N |
| keystrokeEfficiencyPercent | 100 × N / (C + B) |
| netProductionWpm | Primary student speed, 12000 × N / productionDurationMs |
| grossProductionWpm | 12000 × C / productionDurationMs |
| completionWpm | 12000 × N / completionDurationMs |

Shift, Enter and other non-editing controls contribute no counted presses.
Production runs from first insertion to last effective edit. Completion runs
from first insertion to successful Enter. Review runs from last effective edit
to successful Enter. Recording includes physical activity before and after
these boundaries. Failed completion attempts never reset the clock.

Completed sessions require a matching replayed buffer, C − D = N and
extraKeyPresses = D + B. Completion duration must equal production plus review
within floating-point rounding tolerance. Inconsistent evidence raises an
exception. A speed with zero duration is null even if other speeds are defined.

Interrupted and cancelled recordings keep counts and any observed production
span. Without an insertion that span is null. Completion and review durations,
all speeds, efficiency and extra presses are null for unfinished exercises.

## Evidence fields

- Each edit has a one-based session-local `editId`, `strokeId`, `timestampMs`,
  and zero-based buffer lengths `positionBefore` and `positionAfter`.
  Timestamps can tie. Edit order follows the IDs. Available stroke IDs must
  increase and can have gaps for non-editing strokes. Missing IDs remain null.
- An `insert` stores the actual `character` and a one-based `attemptId`.
  Its attempt preserves `typed`, physical `code` when available, `strokeId`,
  `timestampMs`, pre-edit `position`, and `expected`. The field `accepted` is
  true for each insertion. `matchesTargetAtPosition` compares that position
  under the exercise case setting. Both expected and match are null beyond
  the target. A displaced sequence can produce several positional mismatches
  from a single edit. No independent error count follows from these flags.
- A `delete` stores `removedCharacter` and `removedAttemptId` from the last
  retained insertion. Its own stroke ID belongs to Backspace. Original attempts
  survive deletion. A `backspace-noop` leaves the empty buffer unchanged and
  records null for both removal fields.

The getters return array copies containing immutable records.
`replayEdits(history.edits, n)` reconstructs the text after the first n edits,
including no-ops. Zero returns the initial empty buffer. Omitting n replays
the full history. Replay checks operation order, positions and deletion links.
It cannot authenticate physical events or recover missing stroke identities.
