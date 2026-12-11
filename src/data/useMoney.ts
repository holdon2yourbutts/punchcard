// This month's money picture for Home and Budget, from live data. The math is in src/engine/money.ts (shared with
// the notifications); this hook supplies the paychecks and the user's data.
import { useMemo } from 'react';
import { parseDate } from '../engine/dates';
import { firstCheckPeriod, moneyPicture, trendStart } from '../engine/money';
import { usePaychecks } from './usePaychecks';
import { useUserData } from './userData';

export { firstCheckPeriod, TREND_CHECKS } from '../engine/money';

export function useMoney() {
  const { env, tax, budget, bank, bankPrefs, splits: savedSplits, receipts } = useUserData();
  const [y, m] = parseDate(env.today);
  const { paychecks: monthChecks } = usePaychecks(firstCheckPeriod([y, m]), 2);
  const { paychecks: trendChecks } = usePaychecks(trendStart(env.today), 6);
  return useMemo(
    () => moneyPicture({ env, tax, budget, bank, bankPrefs, savedSplits, receipts, monthChecks, trendChecks }),
    [env, tax, budget, bank, bankPrefs, savedSplits, receipts, monthChecks, trendChecks],
  );
}
