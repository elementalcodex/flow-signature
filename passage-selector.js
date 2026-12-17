
export class PassageSelector {

    constructor() {
        this.passages = [];
        this.available = [];
        this.current = null;
    }

    async load() {
        const response = await fetch("./passages.json");

        if (!response.ok) {
            throw new Error("Could not load literary corpus.");
        }

        this.passages = await response.json();
        this.reset();
    }

    reset() {
        this.available = this.passages.filter(
            passage => passage.category !== "benchmark"
        );

        this.current = null;
    }

    next() {
        if (this.available.length === 0) {
            this.reset();
        }

        if (this.available.length === 0) {
            throw new Error("No literary passages available.");
        }

        const index = Math.floor(
            Math.random() * this.available.length
        );

        this.current = this.available.splice(index, 1)[0];

        return this.current;
    }

    getBenchmark() {
        this.current = this.passages.find(
            passage => passage.id === "ocean-001"
        ) ?? null;

        return this.current;
    }

    getCurrent() {
        return this.current;
    }

    get remaining() {
        return this.available.length;
    }

    get total() {
        return this.passages.filter(
            passage => passage.category !== "benchmark"
        ).length;
    }
}
