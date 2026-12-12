import { useEffect, useState } from 'react';
import { watchSent, type InboxItem } from '../data/inbox';
import { useUserData } from '../data/userData';
import Fold from './Fold';
import { money } from './format';

const day = (ms: number) => (ms ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Just now');

/** What happened to a sent item, in a few words. */
function outcome(x: InboxItem, owner: string): string {
  if (x.kind !== 'budget') return x.status === 'new' ? 'Not read yet' : `${owner} read it`;
  const n = Object.keys(x.budgets ?? {}).length;
  switch (x.status) {
    case 'applied': return 'Applied';
    case 'partial': return `${x.applied.length} of ${n} categories applied`;
    case 'rejected': return `${owner} passed on it`;
    case 'read': return `${owner} has seen it`;
    default: return 'Waiting for review';
  }
}

/** What this person sent the other (budget plans, Claude replies and conversations), with whether it was read or applied. */
export default function SentPlans() {
  const { peerUid, selfUid, peerName: ownerName } = useUserData();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  useEffect(() => (peerUid ? watchSent(peerUid, selfUid, setItems, (e) => console.error('sent items', e)) : undefined), [peerUid, selfUid]);
  if (!items?.length) return null;
  const plans = items.filter((x) => x.kind === 'budget');
  return (
    <Fold card title={`Sent to ${ownerName}`} summary={plans[0] ? `Latest plan: ${outcome(plans[0], ownerName).toLowerCase()}` : `${items.length} sent`}>
      <ul className="flowlist">
        {items.slice(0, 8).map((x) => (
          <li key={x.id}>
            <span className="flow-main">
              <span className="flow-label">
                {x.kind === 'budget' ? `Budget plan · ${money(Object.values(x.budgets ?? {}).reduce((s, v) => s + v, 0))} a month` : x.kind === 'chat' ? `Conversation · ${x.turns.length} message${x.turns.length === 1 ? '' : 's'}` : `“${x.text.slice(0, 70)}${x.text.length > 70 ? '…' : ''}”`}
              </span>
              <span className="muted small">{day(x.created)} · {outcome(x, ownerName)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
