// Nonnegative millisecond intervals. Keep measured zero distinct from no sample.
export function summarizeIntervals(values) {
    const count = values.length;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(count / 2);
    const meanMs = count ? values.reduce((sum, value) => sum + value, 0) / count : null;
    const medianMs = !count ? null : count % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
    const sampleSDMs = count < 2 ? null : Math.sqrt(
        values.reduce((sum, value) => sum + (value - meanMs) ** 2, 0) / (count - 1)
    );
    return {
        count, meanMs, medianMs, sampleSDMs,
        cv: sampleSDMs !== null && meanMs > 0 ? sampleSDMs / meanMs : null
    };
}
