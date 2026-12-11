import { describe, expect, it } from 'vitest';
import { billFromRead } from './billRead';

const read = { readable: true, payee: 'Kaiser Permanente', amountDue: 245.1, minimumDue: 0, dueDate: '2026-12-28', recurring: false, about: 'ER visit Nov 3', note: '' };

describe('billFromRead', () => {
  it('makes a one-time bill on the due date, with what it is for', () => {
    expect(billFromRead(read, '2026-12-11', 'x')).toEqual({
      id: 'x', name: 'Kaiser Permanente', amount: 245.1, recurrence: { frequency: 'once', start: '2026-12-28', end: null }, paid: [], added: '2026-12-11', note: 'ER visit Nov 3',
    });
  });
  it('with no due date, it is due today; a regular bill becomes monthly', () => {
    const b = billFromRead({ ...read, dueDate: '', recurring: true, about: '' }, '2026-12-11', 'x');
    expect(b.recurrence).toEqual({ frequency: 'monthly', start: '2026-12-11', end: null });
    expect(b.note).toBeUndefined();
  });
});
