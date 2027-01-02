/**
 * What the page says about the check on later sales beyond validation/forward/result.json. plan.json lists every pool and
 * sales.json 627 sales, too much for the page, so forward-check.test.ts compares these numbers with both.
 */
export const laterRules = { from: 0.2, minSales: 30, share: 0.9, within: 0.03 };
/** Large sales that missed: from pools with a negative adjustment, and from pools whose reserve had changed since the reading. */
export const laterMisses = { negative: 3, changed: 5 };
