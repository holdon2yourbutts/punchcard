import { beforeEach, describe, expect, it, vi } from 'vitest';

// An in-memory Firestore with just what notify.js uses, and a messaging stand-in that records pushes.
const docs = new Map();
const pushes = [];
const snap = (path) => ({ id: path.split('/').pop(), data: () => docs.get(path), ref: { delete: async () => docs.delete(path), parent: { parent: { id: path.split('/')[1] } } } });
const children = (path) => [...docs.keys()].filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'));
const collection = (path, keep = () => true) => ({
  get: async () => ({ docs: children(path).filter((p) => keep(p.split('/').pop())).map(snap) }),
  where: (field, op, v) =>
    collection(path, (id) => keep(id) && (field === 'status' ? docs.get(`${path}/${id}`)?.status === v : op === '>=' ? id >= v : id <= v)),
});
const db = {
  doc: (path) => ({ get: async () => ({ data: () => docs.get(path) }), set: async (v) => docs.set(path, v) }),
  collection,
};
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => db, FieldPath: { documentId: () => '__name__' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({}) }));
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({
    sendEach: async (messages) => {
      pushes.push(...messages);
      return {
        successCount: messages.filter((m) => m.token !== 'dead').length,
        responses: messages.map((m) => (m.token === 'dead' ? { success: false, error: { code: 'messaging/registration-token-not-registered' } } : { success: true })),
      };
    },
  }),
}));

const { notifyUser } = await import('./notify.js');
/** Noon Pacific on Fri Dec 11, 2026. */
const NOON = Date.UTC(2026, 11, 11, 20);
const bill = (name, start, order) => ({ name, amount: 100, recurrence: { frequency: 'monthly', start, end: null }, paid: [], added: '2026-01-01', order });

describe('notifyUser', () => {
  beforeEach(() => {
    docs.clear();
    pushes.length = 0;
    docs.set('users/u/devices/phone', { token: 'good' });
    docs.set('users/u/devices/old', { token: 'dead' });
    docs.set('users/u/config/budget', { billsById: { rent: bill('Rent', '2026-01-13', 0) } });
  });

  it('pushes a new alert to every phone, once, and forgets dead phones', async () => {
    expect(await notifyUser(db, 'u', NOON)).toBe(1);
    expect(pushes.map((p) => [p.token, p.data.title])).toEqual([['good', 'Rent is due Sun, Dec 13'], ['dead', 'Rent is due Sun, Dec 13']]);
    expect(pushes[0].data.url).toBe('#/');
    expect(docs.has('users/u/devices/old')).toBe(false);
    expect(Object.keys(docs.get('users/u/notify/state').sent)).toEqual(['due:rent:2026-12-13']);

    pushes.length = 0;
    expect(await notifyUser(db, 'u', NOON + 3600_000)).toBe(0);
    expect(pushes).toEqual([]);
  });

  it('sends nothing in quiet hours or for kinds turned off', async () => {
    expect(await notifyUser(db, 'u', Date.UTC(2026, 11, 12, 7))).toBe(0); // 11 pm
    docs.set('users/u/config/notifications', { off: ['billDue'], quietStart: 22, quietEnd: 7, timeZone: 'America/Los_Angeles' });
    expect(await notifyUser(db, 'u', NOON)).toBe(0);
    expect(pushes).toEqual([]);
  });

  it('sends at most four a run, the rest next hour', async () => {
    docs.set('users/u/config/budget', { billsById: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`b${i}`, bill(`Bill ${i}`, '2026-01-12', i)])) });
    expect(await notifyUser(db, 'u', NOON)).toBe(4);
    expect(await notifyUser(db, 'u', NOON + 3600_000)).toBe(2);
  });

  it('tells the owner when their partner sends something', async () => {
    docs.set('users/u/config/budget', {});
    docs.set('users/u/inbox/m1', { kind: 'budget', fromName: 'Sam', status: 'new' });
    docs.set('users/u/inbox/m2', { kind: 'note', fromName: 'Sam', status: 'read' });
    expect(await notifyUser(db, 'u', NOON)).toBe(1);
    expect(pushes[0].data).toMatchObject({ title: 'Sam sent a budget plan', url: '#/inbox' });
  });

  it("gives a partner the household's alerts, but not the owner's missed punches", async () => {
    const W = { off: false, start: '07:00', end: '10:00' };
    docs.set('users/u/config/schedules', { firstStart: '2026-12-07', schedules: [{ id: 'A', name: 'A', endDate: null, cycleLength: 7, pattern: [W, W, W, W, W, W, W] }] });
    docs.set('members/p', { owner: 'u' });
    docs.set('users/p/devices/phone', { token: 'hers' });
    expect(await notifyUser(db, 'p', NOON)).toBe(1);
    expect(pushes.map((x) => [x.token, x.data.title])).toEqual([['hers', 'Rent is due Sun, Dec 13']]);

    // Something the owner shared reaches her too.
    pushes.length = 0;
    docs.set('users/p/inbox/c1', { kind: 'chat', fromName: 'Jordan', status: 'new' });
    expect(await notifyUser(db, 'p', NOON + 3600_000)).toBe(1);
    expect(pushes[0].data.title).toBe('Jordan shared an Ask Claude conversation');

    pushes.length = 0;
    await notifyUser(db, 'u', NOON);
    expect(pushes.some((x) => x.data.title.startsWith('Nothing logged'))).toBe(true); // the owner still gets it
  });

  it('does nothing without a phone signed up', async () => {
    docs.delete('users/u/devices/phone');
    docs.delete('users/u/devices/old');
    expect(await notifyUser(db, 'u', NOON)).toBe(0);
  });
});
