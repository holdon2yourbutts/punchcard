import { useLiveDays, type LiveDays } from './useLiveDays';
import { useUserData } from './userData';

/** Saved days from `start` to `end`: from the always-live nearby window when it covers them, otherwise their own listener. */
export function useDays(start: string, end: string): LiveDays {
  const { uid, window } = useUserData();
  const inside = start >= window.start && end <= window.end;
  const own = useLiveDays(uid, inside ? null : start, inside ? null : end);
  return inside ? window : own;
}
