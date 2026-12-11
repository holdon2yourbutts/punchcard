import { arrayRemove, arrayUnion, deleteField, FieldPath, serverTimestamp, type FieldValue } from 'firebase/firestore';

/**
 * Map fields saved key by key, and list fields saved item by item, when the save knows what it started from. Then a
 * save from an old copy only touches what this save changed, so it can't undo a rule the morning auto-sort added
 * (or another device saved) in the meantime.
 */
const KEYED = new Set(['byTxn', 'rules', 'itemRules', 'budgets', 'billLinks', 'cardPlans', 'accountRoles']);
const LISTS = new Set(['custom', 'ignoredRecurring']);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The keys of a map that a save added, changed or removed. */
export function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !same(before[k], after[k]));
}

/**
 * A partial save for a settings document: the data, and the field mask for setDoc's `mergeFields`. Only the fields
 * named in `patch` are written, so other fields stay as they are. With `before` (the copy the patch was made from),
 * maps in KEYED are written only at the keys that changed, and lists in LISTS gain and lose only the items that
 * changed. A field (or key) set to undefined is deleted.
 */
export function patchData(
  patch: Record<string, unknown>,
  before?: Record<string, unknown>,
): { data: Record<string, unknown>; fields: (string | FieldPath)[] } {
  const data: Record<string, unknown | FieldValue> = {};
  const fields: (string | FieldPath)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const old = before?.[k];
    if (KEYED.has(k) && isMap(v) && isMap(old)) {
      const keys = changedKeys(old, v);
      if (!keys.length) continue;
      data[k] = Object.fromEntries(keys.map((key) => [key, v[key] === undefined ? deleteField() : JSON.parse(JSON.stringify(v[key]))]));
      for (const key of keys) fields.push(new FieldPath(k, key));
    } else if (LISTS.has(k) && Array.isArray(v) && Array.isArray(old)) {
      const added = v.filter((x) => !old.includes(x));
      const removed = old.filter((x) => !v.includes(x));
      // A list can take only one of arrayUnion and arrayRemove per save; with both, write it whole.
      if (added.length && removed.length) {
        data[k] = JSON.parse(JSON.stringify(v));
        fields.push(k);
      } else if (added.length || removed.length) {
        data[k] = added.length ? arrayUnion(...added) : arrayRemove(...removed);
        fields.push(k);
      }
    } else {
      // JSON round trip drops undefined inside the value, which Firestore won't store.
      data[k] = v === undefined ? deleteField() : JSON.parse(JSON.stringify(v));
      fields.push(k);
    }
  }
  data.updatedAt = serverTimestamp();
  fields.push('updatedAt');
  return { data, fields };
}
