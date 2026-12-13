/** The longest time a timer in Node.js can wait, almost 25 days. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

export function assertWholeNumber(
  label: string,
  value: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): void {
  if (Number.isInteger(value) && value >= min && value <= max) return;
  const limit =
    max === Number.MAX_SAFE_INTEGER ? `${min} or more` : `${min} to ${max}`;
  throw new Error(`${label} must be a whole number, ${limit}`);
}
