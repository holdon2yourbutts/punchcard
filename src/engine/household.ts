// Personal info Ask Claude plans around: who's in the household and their ages. Saved with the budget.
import { parseDate } from './dates';

export interface Kid {
  id: string;
  /** Optional: Claude can call them by name. */
  name: string;
  /** YYYY-MM-DD; a due date works for a baby on the way. */
  birthday: string;
}

export const RELATIONSHIPS = [
  { value: 'single', label: 'Single' },
  { value: 'partner', label: 'Living with a partner' },
  { value: 'married', label: 'Married' },
] as const;
export type Relationship = (typeof RELATIONSHIPS)[number]['value'];

export interface Household {
  birthYear?: number;
  relationship?: Relationship;
  /** Their partner has income the app doesn't see. */
  partnerIncome?: boolean;
  /** About what that income brings in a month, take-home; optional. */
  partnerMonthly?: number;
  kids: Kid[];
  /** Others who depend on their income (a parent, a relative). */
  otherDependents?: number;
  /** Anything else worth knowing, in their words. */
  notes?: string;
}

export const EMPTY_HOUSEHOLD: Household = { kids: [] };
export const NOTES_MAX = 600;

/** Whole months from `birthday` to `today` (negative before it). */
export function monthsOld(birthday: string, today: string): number {
  const [by, bm, bd] = parseDate(birthday);
  const [ty, tm, td] = parseDate(today);
  return (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0);
}

/** "due in 3 months", "newborn", "8 months", "2 years". */
export function ageText(birthday: string, today: string): string {
  if (birthday > today) {
    const until = monthsOld(today, birthday);
    return until < 1 ? 'due within a month' : `due in ${until} month${until === 1 ? '' : 's'}`;
  }
  const m = monthsOld(birthday, today);
  if (m < 1) return 'newborn';
  if (m < 24) return `${m} month${m === 1 ? '' : 's'}`;
  const y = Math.floor(m / 12);
  return `${y} years`;
}

/** Something has been filled in. */
export const hasHousehold = (h: Household | undefined) =>
  !!h && (h.kids.length > 0 || !!h.birthYear || !!h.relationship || !!h.otherDependents || !!h.notes?.trim());

/** The household for Ask Claude: ages instead of birthdays, and only what's filled in. */
export function householdContext(h: Household | undefined, today: string) {
  if (!hasHousehold(h)) return null;
  const year = parseDate(today)[0];
  const kids = h!.kids.filter((k) => k.birthday);
  return {
    ...(h!.birthYear ? { theirAge: year - h!.birthYear } : {}),
    ...(h!.relationship ? { relationship: RELATIONSHIPS.find((r) => r.value === h!.relationship)?.label } : {}),
    ...(h!.relationship && h!.relationship !== 'single' ? { partnerHasOwnIncome: !!h!.partnerIncome } : {}),
    ...(h!.relationship && h!.relationship !== 'single' && h!.partnerIncome && h!.partnerMonthly ? { partnerTakeHomePerMonth: h!.partnerMonthly } : {}),
    children: kids.map((k) => ({ ...(k.name.trim() ? { name: k.name.trim() } : {}), age: ageText(k.birthday, today) })),
    ...(h!.otherDependents ? { otherDependents: h!.otherDependents } : {}),
    ...(h!.notes?.trim() ? { notes: h!.notes.trim().slice(0, NOTES_MAX) } : {}),
  };
}
