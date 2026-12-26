// Node restores this test-scoped mock after each test.
export function fakeClock(t) {
    let now = 1000;
    t.mock.method(performance, "now", () => now);
    return ms => { now += ms; };
}
