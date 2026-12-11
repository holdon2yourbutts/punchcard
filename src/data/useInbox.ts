import { useEffect, useState } from 'react';
import { watchInbox, type InboxItem } from './inbox';
import { useUserData } from './userData';

/** The owner's live inbox: what their partner sent (src/data/inbox.ts). Nothing for a partner. */
export function useInbox(): InboxItem[] | null {
  const { uid, partner: readOnly } = useUserData();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  useEffect(() => (readOnly ? undefined : watchInbox(uid, setItems, (e) => console.error('inbox', e))), [uid, readOnly]);
  return items;
}
