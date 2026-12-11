// Whether a Claude reply arrived while the Ask Claude panel was closed, for the dot on its button.
import { useSyncExternalStore } from 'react';

let open = false;
let unread = false;
const listeners = new Set<() => void>();
const set = (v: boolean) => {
  if (unread === v) return;
  unread = v;
  for (const l of listeners) l();
};

/** The panel opened (the reply is seen) or closed. */
export function setChatOpen(v: boolean) {
  open = v;
  if (v) set(false);
}

/** A reply (or an error) came back: unread unless the panel is open. */
export function replyArrived() {
  if (!open) set(true);
}

export function useChatUnread(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => unread,
  );
}
