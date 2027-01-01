# Cross-activity compatibility examples

Phase 1I-F tests the [common v1 result](activity-result-schema.md) with
[21 synthetic records](../tests/fixtures/cross-activity-results.json)
and [test-only definitions](../tests/fixtures/cross-activity-profiles.js).
Run `node --test tests/cross-activity.test.js` or `npm test`.
The outer JSON keys are test labels. Each value is an independent result.
The scenario table in the tests selects a trusted definition independently
of the submitted fields. All identities, units, conditions, categories and
versions in these examples are illustrative. No activity has been registered.

| Example | What the result represents |
| --- | --- |
| Logic Lab | Three attempts at one circuit. An unsatisfied objective with unavailable delay, a solution with fractional millisecond delay, and interruption with partial component count and incomplete delay. |
| Semantic Signature | Synonym round with response, correct-response and combination counts. No outcome category required. |
| River Braid | Landing, crash and cancellation. Distance in meters, remaining fuel in liters and a game-specific score. The crash ends a flight with measured zero score. Cancellation leaves the final score incomplete. |
| Elemental Studio | Descriptive artifact creation without a numeric criterion, plus a separate pattern profile with moves and a reproduction outcome. |
| AI Lab | Prediction accuracy in percent and mean absolute error for a synthetic binary prediction task in unitless target units. Generalization evaluated separately and unsuccessful. No performance threshold is derived. |
| Codex Library | Two sequential passage results in one versioned story, a comprehension quiz and a self-acknowledged reading. One passage intentionally omits timing with an unmeasured reason. |
| Honor System Quests | Self-acknowledged and teacher-verified method claims. No measurements, identity, verification authority or invented event timestamps. |
| Scavenger Hunts | Unsuccessful and successful resolution attempts. No hidden content or persistent discovery state. |
| Avatar Forge | Creation and enhancement as separate descriptive completions. No inventory, asset or ownership state. |
| Nanodegree projects | Completed project with design demonstrated and evaluation needing revision. No credential or universal level awarded. |

## Findings and boundaries

Completion records terminal lifecycle independently of objective achievement.
An outcome can express an unsuccessful objective without reclassifying the
attempt as interrupted. An observed zero is numeric. An unavailable value,
an intentionally unmeasured one and a completion-only metric on an unfinished
attempt have distinct missing reasons. Manual completion has no measurement
object. A completed outcome-only profile has empty values and missing maps.
Retries have separate attempt tokens and result IDs. Delivery retries should
reuse the existing immutable result.

Activity, exercise, collection, work, passage and measurement versions
can change independently when the passage and exercise have distinct IDs.
The two reading records use the same work version and different one-based
positions. The fixture requires a position and a resolved clue requires a
submission. The example validator also checks nonnegative physical quantities
and error magnitudes, and bounds correct answers by responses. These rules
belong to the selected domain. The common validator accepts a wider range of
activities. A future registry should bind approved activity and exercise
versions to allowed profiles, conditions and completion methods before
acceptance. Never select those permissions solely from a submitted claim.

No common schema change was needed for these scenarios. Several limits
matter for future designs.

- The common contract cannot express an authorized teacher rubric inside
  a manual completion. Keep a signed or otherwise authorized assessment
  separately linked by result ID if this becomes necessary. The project
  example assumes software-recorded outcomes. It grants no qualification.
- Outcomes use fixed categorical fields on completed measured attempts.
  If an interrupted experiment needs intermediate categorical findings,
  keep detailed evidence separately and consider a versioned profile
  extension after the use case is approved. Do not fabricate completion.
- A passage result alone cannot establish whole-work completion. A future
  progression service could resolve the registry's required passages for a
  specific work version, handle retries and track coverage independently.
- Field allowlists reject extra state. They cannot detect personal data
  deliberately encoded as a syntactically valid identifier. Future producers
  should issue registry IDs and validate membership at a trusted boundary.

## Independent consumers

A future account service could associate an authenticated subject with a
result ID outside the portable record. Authorized dashboards could group
comparable activities and exercise conditions. A portfolio could reference
immutable attempts. Discovery, avatar and reward services could independently
verify eligibility and deduplicate their own effects. No result contains a
reward balance, entitlement, hidden-world state or permission grant.
None of these consumers runs in this increment.

## Statistical observations remain optional

The common envelope has no observation requirement. The current
[observation contract](observations-and-retention.md) validates typing
sources. Tests supply matching source IDs and verify that unrelated results
are still rejected as typing sources. No synthetic typing data is added to
make a non-typing result eligible.

Deferred design work includes the following.

- Ordered sample ordinals preserve order only. Time-dependent models may
  require elapsed intervals, explicit units, time origin and missing-time
  rules in a later observation schema.
- If one extractor emits multiple partitions for the same source, subject
  and metric, introduce explicit versioned partition identity in the
  duplicate key. Define disjointness and avoid counting alternate aggregate
  and ordered representations twice.
- Positive-overlap-only moments require a defined positive subset and its
  denominator. Preserve separate candidate, excluded, eligible and missing
  opportunity counts where justified. Never reinterpret an all-sample mean
  or a missing release as a positive-only statistic or measured zero.
- Batch checks provide no durable processing guarantee. Future consumers
  should atomically record receipt keys and state updates, detect conflicting
  retries and specify replacement rules for revised extractions.
- Non-typing observations would need independently approved source validators,
  subjects, units and extraction definitions. A future dispatcher could select
  those by trusted activity and profile version while retaining typing v1.
  Some activities may never require observations.

No extraction, retention change, model, storage or reward policy is activated.
