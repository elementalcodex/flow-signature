import { validateTypingResult } from "./measurement-profiles.js";

export const observationSchemaVersion = 1;

function check(ok, field) {
    if (!ok) throw new TypeError("Invalid statistical observation: " + field);
}

function data(object, name) {
    const d = Object.getOwnPropertyDescriptor(object, name);
    check(d?.enumerable && Object.hasOwn(d, "value"), name);
    return d.value;
}

function fields(object, names) {
    check(object && typeof object === "object" && Object.getPrototypeOf(object) === Object.prototype &&
        Reflect.ownKeys(object).length === names.length, "record fields");
    for (const name of names) data(object, name);
}

function list(array, validate) {
    check(Array.isArray(array) && Object.getPrototypeOf(array) === Array.prototype &&
        Reflect.ownKeys(array).length === array.length + 1, "list");
    for (let i = 0; i < array.length; i++) validate(data(array, i));
}

const count = n => Number.isSafeInteger(n) && n >= 0;
const token = s => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(s);
const physicalCode = /^(?:Key[A-Z]|Digit[0-9]|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Space|Enter|Tab|Backspace|CapsLock|ShiftLeft|ShiftRight|IntlBackslash|IntlRo|IntlYen|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter|Equal|Comma))$/;

function subject(value, source) {
    const level = data(value, "level");
    if (level === "word" || level === "passage") {
        fields(value, ["level", "id"]);
        check(token(value.id) && (level !== "passage" || value.id === source.exercise.id), "content id");
        return [level, value.id];
    }
    fields(value, ["level", "codes"]);
    list(value.codes, code => check(typeof code === "string" && physicalCode.test(code), "physical code"));
    const n = value.codes.length;
    check(level === "key" && n === 1 || level === "bigram" && n === 2 ||
        level === "trigram" && n === 3 || level === "sequence" && n >= 4, "sequence length");
    return [level, ...value.codes];
}

function validateMetric(metric, unit, level) {
    switch (metric) {
    case "dwell":
        check(level === "key" && unit === "ms", "dwell");
        break;
    case "flight":
    case "overlap":
        check(level === "bigram" && unit === "ms", "pair timing");
        break;
    case "duration":
        check(level !== "key" && unit === "ms", "duration");
        break;
    case "backspaces":
        check(unit === "count", "backspaces");
        break;
    default:
        throw new TypeError("Unknown observation metric");
    }
}

// Necessary bounds for nonnegative samples. Allow floating point roundoff
// without rounding or rewriting any stored statistic.
function checkMoments(metric, n, mean, m2, positive) {
    if (metric === "flight") return;
    const sum = n * mean;
    const upper = sum * (n - 1) * mean;
    const tolerance = 32 * Number.EPSILON * Math.max(upper, m2);
    check(m2 <= upper + tolerance, "nonnegative dispersion");
    if (mean === 0) check(m2 === 0, "zero mean");
    if (metric === "backspaces") {
        const total = Math.round(sum);
        check(count(total) && Math.abs(sum - total) <= 8 * Number.EPSILON * sum, "count total");
        const remainder = total % n;
        const lower = remainder * ((n - remainder) / n);
        check(m2 + tolerance >= lower, "integer dispersion");
        // Sum of squares of integer counts has the same parity as their sum.
        const squares = m2 + total * (total / n);
        if (Number.isSafeInteger(Math.round(squares))) {
            check(Math.abs(squares - Math.round(squares)) <= 32 * Number.EPSILON * squares &&
                Math.round(squares) % 2 === total % 2, "integer squares");
        }
    }
    if (metric === "overlap") {
        check((positive > 0) === (mean > 0), "positive overlap");
        if (positive) {
            const lower = sum * ((n - positive) / positive) * mean;
            check(m2 + tolerance >= lower && (positive === n || m2 > 0) &&
                (positive === 1 || m2 < upper), "overlap dispersion");
        }
    }
}

function payload(o) {
    const { metric, eligibleCount, sampleCount: n, values } = o;
    check(count(eligibleCount) && count(n) && n <= eligibleCount, "sample count");
    const overlap = metric === "overlap";
    if (overlap) check(count(o.overlapCount) && o.overlapCount <= n, "overlap count");
    else check(o.overlapCount === null, "unrelated overlap");
    const valid = x => Number.isFinite(x) && (metric === "flight" || x >= 0);
    if (o.format === "aggregate") {
        fields(values, ["mean", "m2"]);
        const { mean, m2 } = values;
        if (!n) {
            check(mean === null && m2 === null, "empty summary");
            return;
        }
        check(valid(mean) && Number.isFinite(m2) && m2 >= 0 && (n > 1 || m2 === 0), "moments");
        checkMoments(metric, n, mean, m2, o.overlapCount);
        return;
    }
    check(o.format === "ordered", "format");
    let previous = 0;
    let positive = 0;
    list(values, sample => {
        fields(sample, ["ordinal", "value"]);
        check(count(sample.ordinal) && sample.ordinal > previous, "sample order");
        previous = sample.ordinal;
        check(valid(sample.value) && (metric !== "backspaces" || count(sample.value)), "sample value");
        if (sample.value > 0) positive++;
    });
    check(values.length === n && (!overlap || positive === o.overlapCount), "ordered counts");
}

// A source is looked up independently, never embedded in an observation.
// The canonical tuple also serves as the consumer's deduplication key.
export function observationKey(o, source) {
    fields(o, ["recordType", "schemaVersion", "sourceResultId", "extractorId", "extractionVersion",
        "subject", "metric", "unit", "format", "eligibleCount", "sampleCount",
        "overlapCount", "qualityFlags", "values"]);
    check(o.recordType === "statistical-observation" && o.schemaVersion === observationSchemaVersion,
        "schema");
    validateTypingResult(source);
    check(o.sourceResultId === source.resultId, "source");
    check(token(o.extractorId) && token(o.extractionVersion), "extractor");
    const identity = subject(o.subject, source);
    validateMetric(o.metric, o.unit, identity[0]);
    list(o.qualityFlags, flag => check(["missing-releases", "partial-coverage", "ambiguous-input"]
        .includes(flag), "quality flag"));
    check(new Set(o.qualityFlags).size === o.qualityFlags.length &&
        o.qualityFlags.includes("partial-coverage") === (o.sampleCount < o.eligibleCount), "quality");
    payload(o);
    return JSON.stringify([o.schemaVersion, o.sourceResultId, o.extractorId, o.extractionVersion,
        identity, o.metric]);
}

function freeze(value) {
    if (value && typeof value === "object") {
        for (const child of Object.values(value)) freeze(child);
        Object.freeze(value);
    }
    return value;
}

export function snapshotObservation(record, source) {
    observationKey(record, source);
    return freeze(structuredClone(record));
}

// Validate a single delivery batch. No persistent receipt state is implied.
export function snapshotObservationBatch(records, source) {
    const keys = new Set();
    check(Array.isArray(records) && records.length > 0, "empty batch");
    list(records, record => {
        const key = observationKey(record, source);
        check(!keys.has(key), "duplicate observation");
        keys.add(key);
    });
    return freeze(structuredClone(records));
}
