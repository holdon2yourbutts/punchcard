import type { PayCode } from './payCodes';
import type { LogEntry } from './types';

/**
 * One time token as written on the exception log:
 *   "14" → 14:00   "4C" → 04:45   "07B" → 07:30   "15A" → 15:15
 *   "0920" → 09:20 "07:30" → 07:30 "00" → 00:00 (midnight)
 * A = :15, B = :30, C = :45.
 */
const TOKEN = String.raw`(?:\d{1,2}:\d{2}|\d{3,4}|\d{1,2}[ABC]?)`;
const RANGE = new RegExp(String.raw`(${TOKEN})\s*[-–]\s*(${TOKEN})(?![\d:])`, 'i');
const QUARTER: Record<string, number> = { A: 15, B: 30, C: 45 };

export function parseClockToken(token: string): string | null {
  const t = token.trim().toUpperCase();
  let h: number;
  let m = 0;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{1,2}):(\d{2})$/.exec(t))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else if ((match = /^(\d{1,2})(\d{2})$/.exec(t))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else if ((match = /^(\d{1,2})([ABC])?$/.exec(t))) {
    h = Number(match[1]);
    m = match[2] ? QUARTER[match[2]] : 0;
  } else return null;
  if (h > 24 || m > 59) return null;
  return `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** A number of hours at the end of a part: "5", "2.5", "2h", "3 hrs". */
const HOURS = /(?:^|[\s\-@])(\d{1,2}(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)?\s*$/i;

/**
 * Turn a log string into entries.
 *   "STW Selena Thomas 14:00-22:30 / LWOP 22:00-22:30"
 *   "TRO 07B-14 / LWOP 22-22B"    "IRO-0920-15"    "STW-JW 15A-23C"
 *   "TRO 2" / "TVL-PAID 5" / "ONW 5"   → that many hours, no times
 *   "HOL"                              → a paid-not-worked code alone is a full 8-hour day
 * Parts are split on "/", ";" or new lines. The code is the longest known code
 * the part starts with; text between the code and the time range (or hours) is the note.
 */
export function parseLog(log: string, codes: PayCode[]): { entries: LogEntry[]; errors: string[] } {
  const byLength = [...codes].sort((a, b) => b.code.length - a.code.length);
  const entries: LogEntry[] = [];
  const errors: string[] = [];

  for (const part of log.split(/[/;\n]/).map((p) => p.trim()).filter(Boolean)) {
    const upper = part.toUpperCase();
    const code = byLength.find((c) => {
      const k = c.code.toUpperCase();
      return upper.startsWith(k) && (upper.length === k.length || /[\s\-@]/.test(upper[k.length]));
    });
    if (!code) {
      errors.push(`No known pay code at the start of "${part}"`);
      continue;
    }
    const rest = part.slice(code.code.length);
    const clean = (s: string) => s.replace(/^[\s\-@]+|[\s\-@]+$/g, '');
    const range = RANGE.exec(rest);
    const start = range && parseClockToken(range[1]);
    const end = range && parseClockToken(range[2]);
    if (range && start && end) {
      const note = clean(rest.slice(0, range.index));
      entries.push({ code: code.code, start, end, ...(note ? { note } : {}) });
      continue;
    }

    const hours = HOURS.exec(rest);
    if (hours) {
      const n = Number(hours[1]);
      if (!(n > 0 && n <= 24)) {
        errors.push(`"${part}": hours must be more than 0 and at most 24`);
        continue;
      }
      const note = clean(rest.slice(0, hours.index));
      entries.push({ code: code.code, start: '', end: '', hours: n, ...(note ? { note } : {}) });
      continue;
    }

    if (code.kind === 'nonworked') {
      // A paid-not-worked code on its own is a full day (8 hrs, see DEFAULT_NONWORKED_HOURS).
      const note = clean(rest);
      entries.push({ code: code.code, start: '', end: '', ...(note ? { note } : {}) });
      continue;
    }
    errors.push(`"${part}" needs a time range (TRO 07B-14) or a number of hours (TRO 2)`);
  }
  return { entries, errors };
}
