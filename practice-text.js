export const beginnerSettings = Object.freeze({
    typingMode: "natural",
    capitalization: "ignored",
    punctuation: "omitted"
});

const choices = {
    typingMode: ["natural", "strict"],
    capitalization: ["ignored", "required"],
    punctuation: ["omitted", "required"]
};

export function exerciseSettings(overrides = {}) {
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
        throw new TypeError("Expected exercise settings");
    }
    const settings = { ...beginnerSettings };
    for (const [name, value] of Object.entries(overrides)) {
        if (!Object.hasOwn(choices, name) || !choices[name].includes(value)) {
            throw new RangeError(`Invalid exercise setting: ${name}`);
        }
        settings[name] = value;
    }
    return Object.freeze(settings);
}

// Only case is optional in the typed buffer. Extra spaces or punctuation
// must still be edited out, even when absent from the generated target.
function comparisonText(text, settings) {
    return settings.capitalization === "ignored" ? text.toLowerCase() : text;
}

export function matchesPracticeText(typed, practice) {
    return comparisonText(typed, practice.settings) === practice.text;
}

// Source transformations apply only to the practice copy. Keep the literary
// original, attribution and other passage metadata available for the reveal.
export function createPracticePassage(passage, overrides) {
    const settings = exerciseSettings(overrides);
    const original = passage.original ?? passage.text;
    if (typeof original !== "string") {
        throw new TypeError("Expected passage text");
    }
    let text = original.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
        .replace(/[–—]/g, "-").replace(/…/g, "...")
        .replace(/\s+/g, " ");
    if (/[^ -~]/.test(text)) {
        throw new RangeError("Unsupported practice character");
    }
    if (settings.punctuation === "omitted") {
        text = text.replace(/[^a-zA-Z0-9 ]/g, "");
    }
    text = comparisonText(text.replace(/ +/g, " ").trim(), settings);
    if (!text) {
        throw new RangeError("Empty practice target");
    }
    return Object.freeze({ ...passage, text, settings, targetCharacterCount: text.length });
}
