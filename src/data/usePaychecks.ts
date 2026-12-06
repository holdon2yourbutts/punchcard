import { useMemo } from 'react';
import { addDays } from '../engine/dates';
import { getPayPeriod, shiftPayPeriod, type PayPeriod } from '../engine/payPeriod';
import { calculatePaychecks, type Paycheck } from '../engine/period';
import { useDays } from './useDays';
import { useUserData } from './userData';

/**
 * `count` consecutive pay periods starting with the one containing `firstDate`, calculated from live data: shown
 * from the copy on this device at once, then updated when the server answers or anything changes.
 */
export function usePaychecks(firstDate: string, count: number): { paychecks: Paycheck[] | null; error: boolean; synced: boolean } {
  const { env } = useUserData();
  const periods = useMemo(() => {
    const list: PayPeriod[] = [];
    for (let p = getPayPeriod(firstDate), i = 0; i < count; i++, p = shiftPayPeriod(p, 1)) list.push(p);
    return list;
  }, [firstDate, count]);

  // The day before the first period too, for the 2nd-day-off carry.
  const { records, error, synced } = useDays(addDays(periods[0].start, -1), periods[periods.length - 1].end);
  const paychecks = useMemo(() => (records ? calculatePaychecks(periods, records, env) : null), [records, periods, env]);
  return { paychecks, error, synced };
}
