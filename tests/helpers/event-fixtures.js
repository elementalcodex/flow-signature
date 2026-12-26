// Each row is [letter, press ms, release ms]. Omit release for a lost keyup.
export function eventsFor(rows) {
    return rows.flatMap(([key, down, up]) => {
        const stroke = { key, code: "Key" + key.toUpperCase(), repeat: false };
        const events = [{ ...stroke, type: "keydown", timestamp: down }];
        if (up !== undefined) events.push({ ...stroke, type: "keyup", timestamp: up });
        return events;
    }).sort((a, b) => a.timestamp - b.timestamp);
}
