# Calibration Laboratory

From the repository root run `python -m http.server 8000 --bind 127.0.0.1` and open
[the lab](http://127.0.0.1:8000/calibration.html) in a modern browser on localhost.
Use a physical US QWERTY keyboard. The [literary activity](http://127.0.0.1:8000/)
remains separate. No installation, login, remote data service or Submit step is required.

## Conducting a preliminary comparison

1. Choose group A, A1 and Conventional touch typing. Leave one repetition and
   sequential order. Start the run. Read the reference mapping and use the left
   index finger on both F and G for this condition.
2. Type the displayed line, correcting any rejected characters at the same position.
   Release the keys and review the results. The last correct press stops typing time.
   The existing one-second finishing window still applies.
3. Export the session and run JSON. Start another run on the same exercise under
   Deliberate alternative fingering. To reproduce the documented F/G condition,
   follow the experimental notes below.
4. Compare counts and percentages for A1 in the same tab. Keep hardware and settings
   consistent. One trial is a workflow check. Practice, fatigue and order may affect
   results. The technique label records the instructed or reported condition only.
   A fixed condition order is a potential confound.

All groups plus All selected runs all 16 exercises. A group alone limits the set.
Repetitions (1–100 per exercise, default 1) are blocks. Sequential order follows the
JSON array. Randomized order shuffles each fresh block with Fisher–Yates using
one continuous 32-bit state. Starting with the displayed seed, advance
s = (1664525s + 1013904223) modulo 2^32 before each draw. Use floor((i+1)s/2^32)
for the swap at index i. A blank randomized seed generates a uint32. Reuse the
seed, corpus version and settings to replay the planned schedule. Sequential
runs have a null seed. There is no automatic randomization of technique order.

Review each result before choosing Next exercise. Loss of focus during typing
interrupts the trial. Retry repeats the same schedule slot. End run stops early.
An untouched presentation creates no keyboard evidence. Interrupted and cancelled
recordings are exportable but excluded from comparisons. History is in tab memory
only. Save JSON before closing or reloading. Files include raw key values and timing.
Store them as research data. No automatic persistence occurs.

## Corpus and records

Corpus 1.0.0 has A1–A6, B1–B6 and C1–C4. Validation checks schema and identity,
unique group-aligned IDs, required text fields, supported symbols and exact mappings
against [US geometry](keyboard-geometry.md). Character counts, movement counts and
mean Euclidean distance use adjacent symbols within each target. The 256 target
characters yield 240 potential transitions: 90 same-finger different-key, 84
same-hand different-finger, 30 opposite-hand and 36 repeated-key. Observed counts
can differ. The targets are experimental stimuli, with no progression assessment.

Each run export contains schemaVersion, recordType, runId, plan, presentations,
completed, done and sessions. plan holds the corpus and measurement versions,
selection, technique, repetitions, order, seed and schedule. presentations is
the actual one-based order including retries, even for a run stopped early.
Each session is a [v1 recording](structured-records.md) with its existing timing,
quality, features, errors, rhythm, raw events, strokes and attempts. Its metadata
adds runId, mode, corpusId, corpusVersion, measurementVersion, exerciseId, group,
technique, techniqueSource, order, seed, repetition, presentationOrder and diagnostics.
The target is passage. The individual export is the same session object found in
the run. Literary exports and legacy timing calculations are unchanged.

## Experimental notes — confirmed conditions

| Exercise and condition | Reported technique |
| --- | --- |
| A1 · Conventional F/G | The left index finger operated both F and G. |
| A1 · Alternative F/G | The left index finger operated F and the right index finger operated G, using a familiar gaming posture with wrist movement. |
| B3 · Conventional F/J | The left index finger operated F and the right index finger operated J, using conventional home-row posture and finger movement. |

These notes describe the experimental conditions. The keyboard events cannot
verify the fingers used. Posture, movement technique and prior familiarity are
potential confounders. The F/J condition also changes the physical key pair.
Performance differences cannot be attributed solely to finger assignment.

## Diagnostic measurement version 1.0.1

Version 1.0.0 used the magnitude of negative flight as overlap. It could overstate
duration for a nested press and count a zero-duration press as overlapping.
Recompute older diagnostics from their structured evidence using version 1.0.1
before pooling them with new results. Corpus and session schema versions are unchanged.

The reusable analyzeDiagnostics function takes one or more finalized Phase 1E+
session snapshots. Each session is evaluated separately before pooling qualifying
transitions. The comparison table pools transitions within exercise and condition
across completed sessions, weighting each transition equally. It never averages
session percentages or joins the end of one trial to the next. A completed trial
with missing releases still contributes its eligible pairs.

Walk adjacent press-ordered strokes with consecutive IDs. Both require finite
press and release times, mapped physical codes and correct attempts at adjacent
positions. Exclude both sides of each successful retry using the correction
attempt IDs in metadata.errors. A mistake, recorded modifier, Backspace, unmapped
key or incomplete stroke breaks adjacency. Never join the surrounding strokes.
Ignored input such as auto-repeat leaves no additional recorded stroke.
No pause cutoff applies. This complete-pair sample is distinct from the
[press-only clean rhythm](measurement-definitions.md) and legacy whole-session sample.

For each eligible previous stroke p and next stroke q:

- Press interval = q.downMs − p.downMs.
- Overlap = max(0, min(p.upMs, q.upMs) − max(p.downMs, q.downMs)).
  This is the time both keys were depressed. Disjoint intervals, intervals
  that only touch and zero-duration strokes contribute zero overlap.
  For example, [0, 200] and [100, 125] ms share 25 ms. Legacy flight remains
  q.downMs − p.upMs, or −100 ms in this example.
- eligibleCount counts transitions. overlapCount counts strictly positive overlaps.
  overlapPercent = 100 × overlapCount / eligibleCount, null for no eligible pairs.
- intervalMs summarizes all eligible press intervals. positiveOverlapMs summarizes
  only positive overlaps. Both use count, meanMs, medianMs, sampleSDMs and cv as
  defined in the measurement reference. maxOverlapMs is the largest overlap across
  eligible pairs, zero when all are disjoint and null for no eligible pairs.
  With no positive overlaps, positive mean and median are null.

diagnostics includes all, sfo (different keys, same modeled finger), dfo (different
modeled fingers), sameHandDifferent and oppositeHands (DFO subsets), and repeated
(identical physical key, excluded from SFO and DFO). byFinger groups by starting
assignment. byFingerPair and pairs retain direction. Pair rows include both physical
codes in the map key, reference legends, finger codes, relationship and distance.
Finger codes start with L or R for hand, followed by I, M, R or P for index,
middle, ring or pinky. Only observed eligible groups have rows.

Example: F, G, F, G pressed at 0, 100, 200, 280 ms and released at 130, 180,
340, 360 ms give overlaps 30, 0, 60 ms. SFO is 2/3 (66.67%), positive mean and
median 45 ms and maximum 60 ms. F → G overlaps 2/2 and G → F overlaps 0/1.
Repeated F → F is evaluated separately.

## Interpreting SFO

SFO concerns two distinct physical keys assigned to the same finger by the
conventional keyboard model. Assuming reliable keyboard events, positive
simultaneous depression provides evidence of unconventional fingering.
It cannot identify the fingers used. Absence of SFO does not establish conventional
fingering. SFO percentage measures how often eligible same-finger transitions
overlap. It is neither a proficiency score nor an estimate of the percentage
of all fingering that is incorrect.
Keyboard rollover, layout, browser timing, lost releases and exclusions may affect
comparability. The system applies no classifications, proficiency cutoffs or scores.
