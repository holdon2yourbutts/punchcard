import { deleteField, serverTimestamp, type FieldValue } from 'firebase/firestore';

/**
 * A partial save for a settings document: the data, and the field mask for setDoc's `mergeFields`. Only the fields
 * named in `patch` are written, each replaced whole, so other fields stay as they are (another device's edits, or
 * what the morning auto-sort wrote). A field set to undefined is deleted.
 */
export function patchData(patch: Record<string, unknown>): { data: Record<string, unknown>; fields: string[] } {
  const data: Record<string, unknown | FieldValue> = {};
  for (const [k, v] of Object.entries(patch)) {
    // JSON round trip drops undefined inside the value, which Firestore won't store.
    data[k] = v === undefined ? deleteField() : JSON.parse(JSON.stringify(v));
  }
  data.updatedAt = serverTimestamp();
  return { data, fields: Object.keys(data) };
}
