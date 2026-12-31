// Assertion for tight loops (per note, per hit). As strict as expect(cond).toBe(true), but the message is only built
// when the check fails: a property test makes millions of these, and building an expect() and its text for each one
// took most of the test's time.
export function check(cond: boolean, message: () => string): asserts cond {
  if (!cond) throw new Error(message());
}
