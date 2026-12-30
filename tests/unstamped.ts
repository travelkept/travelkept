/**
 * A trip without the change times and removal records its saves add, for tests about other things
 * than sync, which compare what was saved with what they gave.
 */
export function unstamped<T>(value: T): T {
  if (Array.isArray(value)) return value.map(unstamped) as T;
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "changedAt" && k !== "removed").map(([k, v]) => [k, unstamped(v)])) as T;
}
