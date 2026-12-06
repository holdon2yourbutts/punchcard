import { useEffect, useState } from 'react';
import type { DayRecord } from '../engine/types';
import { watchDays } from './store';

export interface LiveDays {
  /** null until the first answer (normally the on-device copy, almost at once). */
  records: Map<string, DayRecord> | null;
  /** The server has answered at least once, so a missing day really has nothing saved. */
  synced: boolean;
  /** No server answer after a few seconds (weak or no signal): what's shown is the on-device copy. */
  slow: boolean;
  error: boolean;
}

const SLOW_MS = 6000;

/** Saved days from `start` to `end`, kept live. Pass nulls to turn it off. */
export function useLiveDays(uid: string, start: string | null, end: string | null): LiveDays {
  const key = start && end ? `${uid}|${start}|${end}` : null;
  const [state, setState] = useState<{ key: string; records: Map<string, DayRecord>; synced: boolean } | null>(null);
  const [slow, setSlow] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !start || !end) return;
    const timer = setTimeout(() => setSlow(key), SLOW_MS);
    const stop = watchDays(
      uid,
      start,
      end,
      (records, fromCache) => {
        if (!fromCache) clearTimeout(timer);
        // Once the server has answered, stay "synced" even if the phone later drops offline.
        setState((prev) => ({ key, records, synced: !fromCache || (prev?.key === key && prev.synced) }));
      },
      (e) => {
        console.error('watchDays failed', e);
        setFailed(key);
      },
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [uid, key, start, end]);

  const current = state?.key === key ? state : null;
  return {
    records: current?.records ?? null,
    synced: current?.synced ?? false,
    slow: slow === key && !current?.synced,
    error: failed === key && !current,
  };
}
