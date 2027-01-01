export const resultSchemaVersion = 1;
export const resultRecordType = "activity-result";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const own = Object.hasOwn;

function requireValid(condition, field) {
    if (!condition) throw new TypeError(`Invalid activity result: ${field}`);
}

// Check descriptors before reading values. Never silently drop properties through
// JSON serialization or invoke accessors while checking a submitted record.
function fields(value, name, required, optional = []) {
    requireValid(value !== null && typeof value === "object" &&
        Object.getPrototypeOf(value) === Object.prototype, name);
    const allowed = new Set([...required, ...optional]);
    for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        requireValid(allowed.has(key) && descriptor.enumerable && own(descriptor, "value"),
            `${name}.${String(key)}`);
    }
    for (const key of required) requireValid(own(value, key), `${name}.${key}`);
}

function token(value, path) {
    requireValid(typeof value === "string" && identifier.test(value), path);
}

function identity(value, name) {
    fields(value, name, ["id", "version"], name === "exercise" ? ["contentRef"] : []);
    token(value.id, name + ".id");
    if (value.version !== null) token(value.version, name + ".version");
}

function content(exercise) {
    const ref = exercise.contentRef;
    const kinds = ["collection", "work", "passage"];
    fields(ref, "contentRef", [], ["sequencePosition",
        ...kinds.flatMap(kind => [kind + "Id", kind + "Version"])]);
    requireValid(kinds.some(kind => own(ref, kind + "Id")), "empty contentRef");
    for (const kind of kinds) {
        const id = kind + "Id";
        const version = kind + "Version";
        if (!own(ref, id)) {
            requireValid(!own(ref, version), version);
            continue;
        }
        token(ref[id], id);
        if (kind === "passage" && ref[id] === exercise.id) {
            requireValid(!own(ref, version) || ref[version] === exercise.version, version);
        } else {
            requireValid(own(ref, version), version);
            if (ref[version] !== null) token(ref[version], version);
        }
    }
    if (own(ref, "sequencePosition")) {
        requireValid(own(ref, "workId") && ref.workVersion !== null && own(ref, "passageId") &&
            Number.isSafeInteger(ref.sequencePosition) && ref.sequencePosition > 0, "sequencePosition");
    }
}

function utc(value, name) {
    requireValid(typeof value === "string" &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value), name);
    const time = Date.parse(value);
    requireValid(Number.isFinite(time) &&
        new Date(time).toISOString().slice(0, 19) === value.slice(0, 19), name);
    return time;
}

function timestamps(result) {
    const recorded = utc(result.recordedAt, "recordedAt");
    const start = result.startedAt === null ? null : utc(result.startedAt, "startedAt");
    const end = result.endedAt === null ? null : utc(result.endedAt, "endedAt");
    requireValid((start === null || start <= recorded) && (end === null || end <= recorded) &&
        (start === null || end === null || start <= end), "timestamp order");
}

function flags(value, allowed) {
    requireValid(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
        value.length > 0 && Reflect.ownKeys(value).length === value.length + 1, "qualityFlags");
    for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, i);
        requireValid(descriptor?.enumerable && own(descriptor, "value"), "qualityFlags");
        token(descriptor.value, "qualityFlags");
        requireValid(allowed?.includes(descriptor.value), "unrecognized quality flag");
    }
    requireValid(new Set(value).size === value.length, "duplicate qualityFlags");
}

// Definition comes from trusted application code, never from the submitted JSON.
function categories(data, name, definition) {
    fields(data, name, Object.keys(definition));
    for (const [key, allowed] of Object.entries(definition)) {
        const value = data[key];
        requireValid((typeof value === "boolean" || typeof value === "string" || Number.isFinite(value)) &&
            Array.isArray(allowed) && allowed.includes(value), name + "." + key);
    }
}

function measurements(result, definition) {
    const m = result.measurements;
    fields(m, "measurements", ["profile", "version", "values", "missing"], ["outcome"]);
    token(m.profile, "profile");
    token(m.version, "measurement version");
    requireValid(definition && definition.activityId === result.activity.id &&
        definition.profile === m.profile && definition.version === m.version, "measurement definition");
    categories(result.conditions, "conditions", definition.conditions ?? {});
    if (definition.outcome && result.status === "completed") {
        categories(m.outcome, "outcome", definition.outcome);
    } else {
        requireValid(!own(m, "outcome"), "unexpected outcome");
    }
    const metrics = Object.keys(definition.metrics);
    requireValid(metrics.length || Object.keys(definition.outcome ?? {}).length, "empty measurement definition");
    fields(m.values, "values", metrics);
    fields(m.missing, "missing", [], metrics);
    for (const key of metrics) {
        const rule = definition.metrics[key];
        const value = m.values[key];
        const path = "measurements.values." + key;
        requireValid(["number", "count", "percent", "durationMs"].includes(rule.type), path);
        if (rule.completionOnly && result.status !== "completed") {
            requireValid(value === null && own(m.missing, key) && m.missing[key] === "incomplete", path);
        } else if (value === null) {
            requireValid(own(m.missing, key) && ["unavailable", "unmeasured"].includes(m.missing[key]) &&
                rule.allowMissing?.includes(m.missing[key]), path);
        } else {
            requireValid(!own(m.missing, key) && Number.isFinite(value), path);
            if (rule.type === "count") requireValid(Number.isSafeInteger(value) && value >= 0, path);
            if (rule.type === "percent") requireValid(value >= 0 && value <= 100, path);
            if (rule.type === "durationMs") requireValid(value >= 0, path);
        }
    }
}

const required = ["activity", "exercise", "status", "completionMethod", "startedAt",
    "endedAt", "conditions", "measurements"];
const optional = ["runId", "presentationOrder", "reason", "qualityFlags", "source"];
const generated = ["recordType", "schemaVersion", "resultId", "recordedAt"];

export function validateDraftFields(draft) {
    fields(draft, "draft", required, optional);
}

export function validateActivityResult(result, definition) {
    fields(result, "result", [...required, ...generated], optional);
    requireValid(result.recordType === resultRecordType && result.schemaVersion === resultSchemaVersion, "schema");
    requireValid(typeof result.resultId === "string" && uuid.test(result.resultId), "resultId");
    identity(result.activity, "activity");
    identity(result.exercise, "exercise");
    if (own(result.exercise, "contentRef")) content(result.exercise);
    timestamps(result);
    if (own(result, "runId")) requireValid(typeof result.runId === "string" && uuid.test(result.runId), "runId");
    if (own(result, "presentationOrder")) {
        requireValid(own(result, "runId") && Number.isSafeInteger(result.presentationOrder) &&
            result.presentationOrder > 0, "presentationOrder");
    }
    if (own(result, "source")) {
        fields(result.source, "source", ["schemaVersion", "measurementVersion"]);
        requireValid(Number.isSafeInteger(result.source.schemaVersion) && result.source.schemaVersion > 0,
            "source.schemaVersion");
        if (result.source.measurementVersion !== null) token(result.source.measurementVersion, "source.measurementVersion");
    }
    const completed = result.status === "completed";
    requireValid(completed || ["interrupted", "cancelled"].includes(result.status), "status");
    requireValid(completed ? ["measured", "teacher-verified", "self-acknowledged"].includes(result.completionMethod)
        : result.completionMethod === null, "completionMethod");
    if (own(result, "reason")) {
        token(result.reason, "reason");
        requireValid(!completed && definition?.reasons?.[result.status]?.includes(result.reason), "reason");
    }
    if (completed && result.completionMethod !== "measured") {
        // A syntactically valid claim carries no teacher authorization.
        requireValid(result.measurements === null && !own(result, "qualityFlags") &&
            !own(result, "source"), "manual completion");
        fields(result.conditions, "conditions", []);
    } else {
        measurements(result, definition);
        if (own(result, "qualityFlags")) flags(result.qualityFlags, definition.qualityFlags);
    }
    return true;
}
