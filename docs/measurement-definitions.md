# Error and rhythm measurements

Finalized Flow Signature v1 recordings add `metadata.errors` and `metadata.rhythm`.
These include partial observations from interrupted and cancelled recordings.
Read `metadata.status` before comparing sessions. An untouched exercise creates
no recording. Older v1 exports may lack these objects. Strict property allowlists
must accommodate them. See [structured records](structured-records.md) for inputs.

## Error episodes

Process character attempts in recorded order. A rejected character starts an
episode. Each consecutive rejection at the same zero-based position and expected
character extends it. A successful attempt at that target closes it. An unexpected
change of target leaves the preceding episode unresolved. Recorded non-character
presses neither count as attempts nor split episodes. Time spent on these presses
or pauses remains in the measured elapsed interval. The term correction means
only that the expected character was subsequently accepted.

Fields of `metadata.errors`:

| Field | Meaning |
| --- | --- |
| incorrectAttempts | Number of rejected character presses, including repeats of the same wrong character entered as separate presses |
| backspaceCount | Number of recorded Backspace presses, including those with no release. Auto-repeat and ignored pre-session Backspace do not count |
| episodeCount | Number of error groups, including unresolved ones |
| isolatedCount | Groups with exactly one observed rejection |
| cascadeCount | Groups with two or more observed rejections |
| resolvedEpisodeCount | Groups with a matching correct press |
| unresolvedEpisodeCount | Groups without a matching correct press |
| episodes | Ordered detail records below |
| recovery | Statistics of first rejection to correction, one sample per resolved episode |
| finalRetry | Statistics of last rejection to correction, one sample per resolved episode |

Each element of `episodes` contains:

| Field | Meaning |
| --- | --- |
| episodeId | One-based group number within this recording |
| position, expected | Original zero-based target index and required character |
| rejectedAttemptIds, rejectedCharacters | Parallel arrays in attempt order, including duplicates and case |
| classification | `isolated` or `cascade` by observed group size, independent of resolution |
| resolved | Whether a correct press closed the group |
| firstErrorMs, lastErrorMs | First and last rejected press timestamps relative to recording start |
| correctionAttemptId, correctedAtMs | Closing attempt ID and press timestamp, both null if unresolved |
| recoveryDurationMs | correctedAtMs − firstErrorMs, null if unresolved |
| finalRetryDurationMs | correctedAtMs − lastErrorMs, null if unresolved |

A single rejection yields equal first and last durations when resolved. A timeout,
cancellation or interruption cannot supply a correction. Counts describe observed
activity only and say nothing about intent.

## Continuous character sequences and clean press rhythm

Fields of `metadata.rhythm`:

- `longestCorrectSequence` counts characters in the longest consecutive run of
  correct attempts. Each rejection ends a run. A successful retry can start a run.
  Shift and Backspace do not participate in this character-only count.
- `longestCleanSequence` counts characters in the longest run of correct,
  non-retry attempts at adjacent positions and consecutive recorded stroke IDs.
  A recorded non-character press breaks the run even when the character attempts
  on either side are correct. A successful retry never belongs to a clean run.
  A subsequent eligible character can begin a new one.
- `cleanRhythm` summarizes the press intervals within those clean runs. For each
  original neighboring pair satisfying the run rules, take later timestampMs
  minus earlier timestampMs. Pool eligible intervals across runs without joining
  run endpoints. A run of k characters supplies k − 1 intervals.
- `excludedIntervalCount` equals max(0, number of attempts − 1) minus
  cleanRhythm.count. It counts excluded candidate character pairs, not keyups
  or individual non-character presses.

Both run lengths are null without character attempts, zero with attempts but
no qualifying characters, and one for a longest singleton. Correct spaces count.
No pause cutoff is applied. Releases, including overlapping releases, do not break
runs. Keys filtered before recording cannot break a run because there is no
evidence of them. Stroke IDs are consecutive for all recorded presses in this
version. These rules assume ordered unmodified session records.

## Statistics and units

Each of `recovery`, `finalRetry` and `cleanRhythm` has the following fields.
For eligible millisecond durations x₁ through xₙ:

| Field | Formula and availability |
| --- | --- |
| count | n, including measured zeros. Zero when there are no eligible observations |
| meanMs | Sum of x divided by n, null for n = 0 |
| medianMs | Middle value after numeric sorting or mean of the middle two, null for n = 0 |
| sampleSDMs | Square root of [sum of (x − meanMs)² divided by (n − 1)], null for n < 2 |
| cv | sampleSDMs divided by meanMs, dimensionless, null unless n ≥ 2 and meanMs > 0 |

For example, 100, 300 and 200 ms give a mean and median of 200 ms,
sample SD of 100 ms and CV of 0.5. Equal positive intervals give CV zero.
Two zero intervals have SD zero and undefined CV.

## Scope of the evidence

These new measurements require observed presses only. Missing releases leave
the press evidence intact. Historical `metadata.features` remains unchanged:
it uses the completed press-release pairs in press order, including paired
errors and controls. Its neighboring completed strokes can span an unpaired
press. This legacy sample differs from the new consecutive-press sample.
Review `metadata.quality` alongside both. No release or transition is imputed
for the new analysis. Timing reflects recorded input and application processing.
It cannot establish finger identity, intent, or the cause of a pause.
