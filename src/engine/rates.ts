/** A base rate that takes effect on `from` (inclusive) and lasts until the next change. */
export interface RateChange {
  from: string; // YYYY-MM-DD
  rate: number;
}

export const sortRates = (rates: RateChange[]) => [...rates].sort((a, b) => a.from.localeCompare(b.from));

/** The base rate in effect on `date`. Dates before the first change use the first rate. */
export function rateOn(rates: RateChange[], date: string): number {
  const sorted = sortRates(rates);
  let rate = sorted[0]?.rate ?? 0;
  for (const r of sorted) {
    if (r.from <= date) rate = r.rate;
    else break;
  }
  return rate;
}
