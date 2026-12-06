import { createContext, useContext } from 'react';
import type { DayEnv } from '../engine/period';
import type { RateChange } from '../engine/rates';
import type { ResolvedSchedule, ScheduleSet } from '../engine/schedule';
import type { LiveDays } from './useLiveDays';

export interface UserData {
  uid: string;
  rates: RateChange[];
  scheduleSet: ScheduleSet;
  /** Schedules with their start dates worked out. */
  schedules: ResolvedSchedule[];
  /** Everything the pay calculations need besides the saved days. */
  env: DayEnv;
  /** Saved days from the previous pay period through the next, kept live so those screens open instantly. */
  window: LiveDays & { start: string; end: string };
  saveRates: (rates: RateChange[]) => Promise<void>;
  saveScheduleSet: (set: ScheduleSet) => Promise<void>;
}

export const UserDataContext = createContext<UserData | null>(null);

export function useUserData(): UserData {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error('useUserData must be used inside <UserDataProvider>');
  return ctx;
}
