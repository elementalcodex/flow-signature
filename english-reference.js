
export const ENGLISH_LETTER_FREQUENCIES = {
    a: 8.167,
    b: 1.492,
    c: 2.782,
    d: 4.253,
    e: 12.702,
    f: 2.228,
    g: 2.015,
    h: 6.094,
    i: 6.966,
    j: 0.153,
    k: 0.772,
    l: 4.025,
    m: 2.406,
    n: 6.749,
    o: 7.507,
    p: 1.929,
    q: 0.095,
    r: 5.987,
    s: 6.327,
    t: 9.056,
    u: 2.758,
    v: 0.978,
    w: 2.360,
    x: 0.150,
    y: 1.974,
    z: 0.074
};

export function compareLetterFrequencies(letters) {

    const total = letters.reduce(
        (sum, entry) => sum + entry.count, 0
    );

    return letters.map(entry => {

        const observed = total > 0
            ? entry.count / total * 100
            : 0;

        const expected =
            ENGLISH_LETTER_FREQUENCIES[entry.item] ?? 0;

        return {
            letter: entry.item,
            count: entry.count,
            observed,
            expected,
            expectedCount: total * expected / 100,
            difference: observed - expected,
            ratio: expected > 0
                ? observed / expected
                : null
        };

    }).sort((a, b) =>
        a.letter.localeCompare(b.letter)
    );
}

export function calculateLetterDeviation(comparison) {

    return comparison.reduce(
        (sum, entry) =>
            sum + Math.abs(entry.difference),
        0
    ) / 2;
}
