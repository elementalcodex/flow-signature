# Classroom practice and development access

Open the practice directory normally for the classroom view. Each page load
starts with the opening benchmark. Classroom sessions use Natural Mode,
ignored capitalization and omitted punctuation. The existing technique value
`unknown` means unspecified. No finger technique is inferred.

**Reveal literary source** starts checked. Change it before recording or
between exercises. While checked, literary completion reveals the original
passage and the two primary results. The opening benchmark has no attribution.
After a literary reveal, Tab visits the source link when available, the checkbox
and then Next passage. The new setting applies to the next recording.

Uncheck it for continuous practice, including the opening exercise. Enter
must still confirm an exact match. Advancement waits for outstanding releases
or the normal finishing timeout. The new exercise receives focus and shows
the previous net production WPM and keystroke efficiency. Unfinished recordings
never trigger automatic advancement.

## Shared devices

Finalized classroom snapshots stay in this page's memory, including cancelled
and interrupted recordings, physical keystrokes and deleted text. A long
practice session uses more memory as it accumulates evidence. **Reload the
page or close the tab between students.** Next passage and Try again do not
clear earlier recordings. No recording is uploaded or written to browser
storage. Do not enter sensitive text into the practice field.

For local verification, the browser console can inspect a copy of the latest
classroom recording or an earlier zero-based index. This does not change the
underlying recording.

```js
const practice = await import("./app.js");
practice.getClassroomRecording();
practice.getClassroomRecording(0);
```

## Research and testing

Run `python -m http.server 8000 --bind 127.0.0.1` at the repository root.
Use these relative paths under the application directory.

| Path | Access |
| --- | --- |
| `./` | Classroom practice |
| `./?research=1` | Configurable Natural or Strict practice, capitalization, punctuation, technique, Natural session details and Export session |
| `./calibration.html` | Calibration Laboratory and its session and run exports |
| `./corpus-report.html` | Literary corpus analysis |
| `./candidate-report.html` | Candidate selection and strategy comparison |

For example, open `http://127.0.0.1:8000/?research=1` locally. The query flag
selects the existing controls and provides no access control. Opening the
research view creates a separate page session. Export research recordings
before starting a new recording or leaving the page. Historical technique
values, the calibration defaults and measurement versions are unchanged.
