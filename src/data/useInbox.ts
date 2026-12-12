import { useEffect, useState } from 'react';
import { watchInbox, type InboxItem } from './inbox';
import { useUserData } from './userData';

/** This person's live inbox: what the other person sent them (src/data/inbox.ts). */
export function useInbox(): InboxItem[] | null {
  const { selfUid } = useUserData();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  useEffect(() => watchInbox(selfUid, setItems, (e) => console.error('inbox', e)), [selfUid]);
  return items;
}
