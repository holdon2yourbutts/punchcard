import type { BillRead } from '../data/aiApi';
import type { Bill } from '../engine/budget';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

/** The bill a scan becomes: one time on its due date (or monthly when it looks like a regular bill), not yet saved. */
export function billFromRead(read: BillRead, today: string, id = newId()): Bill {
  return {
    id,
    name: read.payee || 'Bill from the mail',
    amount: read.amountDue,
    recurrence: { frequency: read.recurring ? 'monthly' : 'once', start: read.dueDate || today, end: null },
    paid: [],
    added: today,
    ...(read.about ? { note: read.about } : {}),
  };
}
