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
 * A partial save for a settings document (see writePatch in store.ts): `data` and its field mask for setDoc's
 * `mergeFields`, which replaces exactly those fields; and `appends`, list items to add or remove (arrayUnion /
 * arrayRemove), which must be written apart with `merge: true`. (Under mergeFields a masked field that holds only an
 * append is cleared first, so each save would leave just the newest item.) Only the fields named in `patch` are
 * written. With `before` (the copy the patch was made from), maps in KEYED are written only at the keys that changed,
 * and lists in LISTS gain and lose only the items that changed. A field (or key) set to undefined is deleted.
 */
export interface Patch {
  data: Record<string, unknown>;
  fields: (string | FieldPath)[];
  appends: Record<string, unknown>;
}

export function patchData(patch: Record<string, unknown>, before?: Record<string, unknown>): Patch {
  const data: Record<string, unknown | FieldValue> = {};
  const fields: (string | FieldPath)[] = [];
  const appends: Record<string, unknown> = {};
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
        appends[k] = added.length ? arrayUnion(...added) : arrayRemove(...removed);
      }
    } else {
      // JSON round trip drops undefined inside the value, which Firestore won't store.
      data[k] = v === undefined ? deleteField() : JSON.parse(JSON.stringify(v));
      fields.push(k);
    }
  }
  data.updatedAt = serverTimestamp();
  fields.push('updatedAt');
  return { data, fields, appends };
}

const clean = (v: unknown) => JSON.parse(JSON.stringify(v));

/** A list of items with ids, each given an `order` if it has none yet: after the highest so far, in list order. */
export function withOrder<T extends { id: string; order?: number }>(items: T[]): T[] {
  let top = Math.max(-1, ...items.map((x) => (typeof x.order === 'number' ? x.order : -1)));
  return items.map((x) => (typeof x.order === 'number' ? x : { ...x, order: ++top }));
}

/**
 * A list of items with ids, saved into a map field (`field`, keyed by id) one item and one property at a time:
 * - added and removed items are written or deleted at their own key;
 * - a changed item has only its changed properties written, and in `lists` (like a bill's paid dates) only the dates
 *   added or removed, so two devices marking different due dates paid both count.
 * Without `before` (the field isn't saved as a map yet) the whole map is written once.
 */
export function itemsPatch<T extends { id: string }>(
  field: string,
  after: T[],
  before: T[] | null,
  lists: readonly string[] = [],
): Patch {
  if (!before) return { data: { [field]: Object.fromEntries(after.map((x) => [x.id, clean(x)])) }, fields: [field], appends: {} };
  const map: Record<string, unknown> = {};
  const fields: (string | FieldPath)[] = [];
  /** Paid dates added or removed, by item: written apart (see patchData). */
  const adds: Record<string, Record<string, unknown>> = {};
  const old = new Map(before.map((x) => [x.id, x as Record<string, unknown>]));
  const now = new Map(after.map((x) => [x.id, x as Record<string, unknown>]));
  for (const id of old.keys()) {
    if (now.has(id)) continue;
    map[id] = deleteField();
    fields.push(new FieldPath(field, id));
  }
  for (const [id, item] of now) {
    const was = old.get(id);
    if (!was) {
      map[id] = clean(item);
      fields.push(new FieldPath(field, id));
      continue;
    }
    const props: Record<string, unknown> = {};
    for (const k of changedKeys(was, item)) {
      const v = item[k];
      const prev = was[k];
      if (lists.includes(k) && Array.isArray(v) && Array.isArray(prev)) {
        const added = v.filter((x) => !prev.includes(x));
        const removed = prev.filter((x) => !v.includes(x));
        if (!added.length && !removed.length) continue; // same dates in another order
        if (added.length && removed.length) props[k] = clean(v);
        else {
          adds[id] = { ...adds[id], [k]: added.length ? arrayUnion(...added) : arrayRemove(...removed) };
          continue;
        }
      } else {
        props[k] = v === undefined ? deleteField() : clean(v);
      }
      fields.push(new FieldPath(field, id, k));
    }
    if (Object.keys(props).length) map[id] = props;
  }
  return {
    data: fields.length ? { [field]: map } : {},
    fields,
    appends: Object.keys(adds).length ? { [field]: adds } : {},
  };
}
