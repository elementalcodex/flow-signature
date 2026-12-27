
export class KeyboardGeometry {

    constructor() {
        this.keys = new Map();

        this.addRow("QWERTYUIOP", 0, 0, [
            "LP", "LR", "LM", "LI", "LI",
            "RI", "RI", "RM", "RR", "RP"
        ]);

        this.addRow("ASDFGHJKL", 0.25, 1, [
            "LP", "LR", "LM", "LI", "LI",
            "RI", "RI", "RM", "RR"
        ]);
        // US reference label for this physical position, including shifted input.
        this.keys.set("Semicolon", {
            letter: ";", x: 9.25, y: 1, finger: "RP", hand: "R"
        });

        this.addRow("ZXCVBNM", 0.75, 2, [
            "LP", "LR", "LM", "LI", "LI",
            "RI", "RI"
        ]);
    }

    addRow(letters, offset, y, fingers) {
        for (let i = 0; i < letters.length; i++) {

            this.keys.set("Key" + letters[i], {
                letter: letters[i],
                x: i + offset,
                y: y,
                finger: fingers[i],
                hand: fingers[i][0]
            });
        }
    }

    getKey(code) {
        return this.keys.get(code) ?? null;
    }

    getDistance(codeA, codeB) {
        const a = this.getKey(codeA);
        const b = this.getKey(codeB);

        if (!a || !b) return null;

        return Math.hypot(
            b.x - a.x,
            b.y - a.y
        );
    }

    getRelationship(codeA, codeB) {
        const a = this.getKey(codeA);
        const b = this.getKey(codeB);

        if (!a || !b) return null;

        if (codeA === codeB) {
            return "same-key";
        }

        if (a.hand !== b.hand) {
            return "opposite-hands";
        }

        if (a.finger === b.finger) {
            return "same-finger";
        }

        return "same-hand-different-fingers";
    }

    describeTransition(codeA, codeB) {
        const a = this.getKey(codeA);
        const b = this.getKey(codeB);

        if (!a || !b) return null;

        return {
            from: a.letter,
            to: b.letter,
            distance: this.getDistance(codeA, codeB),
            relationship: this.getRelationship(codeA, codeB),
            fromFinger: a.finger,
            toFinger: b.finger
        };
    }
}
