// SimpleFIN protocol helpers (https://www.simplefin.org/protocol.html), kept free of Firebase so they can be tested.
//
//   Setup token  — Base64 of a one-time claim URL the user copies from SimpleFIN Bridge.
//   Claim        — POST to that URL; the response body is the Access URL (https://user:pass@host/simplefin).
//   Access URL   — a password to the user's bank data: kept server-side only, never sent to the app.
//   /accounts    — balances and transactions; at most 90 days per request, about 24 requests a day.

/** Hosts we'll POST a claim to or fetch from: SimpleFIN's own bridge, so a pasted token can't aim the server anywhere else. */
const ALLOWED_HOST = /(^|\.)simplefin\.org$/i;

export class SimplefinError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {URL} url */
const checkHost = (url) => {
  if (url.protocol !== 'https:' || !ALLOWED_HOST.test(url.hostname)) {
    throw new SimplefinError('bad-host', 'Only SimpleFIN Bridge (simplefin.org) links are supported.');
  }
};

/** The claim URL inside a setup token. */
export function claimUrlFromToken(token) {
  const clean = String(token ?? '').replace(/\s+/g, '');
  let url;
  try {
    url = new URL(Buffer.from(clean, 'base64').toString('utf8').trim());
  } catch {
    throw new SimplefinError('bad-token', "That doesn't look like a SimpleFIN setup token. Copy the whole token from SimpleFIN Bridge.");
  }
  checkHost(url);
  return url.toString();
}

/** Splits an Access URL into the base URL to call and the Basic auth header carrying its credentials. */
export function parseAccessUrl(accessUrl) {
  let url;
  try {
    url = new URL(String(accessUrl).trim());
  } catch {
    throw new SimplefinError('bad-access-url', 'SimpleFIN sent back something unexpected. Try again with a new setup token.');
  }
  checkHost(url);
  if (!url.username) throw new SimplefinError('bad-access-url', 'SimpleFIN sent back something unexpected. Try again with a new setup token.');
  const auth = 'Basic ' + Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64');
  url.username = '';
  url.password = '';
  return { base: url.toString().replace(/\/+$/, ''), auth };
}

/** GET /accounts for the last `days` days (protocol v2, pending included). `now` is in milliseconds. */
export function accountsUrl(base, now, days) {
  const start = Math.floor(now / 1000) - days * 86400;
  return `${base}/accounts?version=2&pending=1&start-date=${start}`;
}

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const str = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Most transactions kept (newest first): plenty for 60 days, well under Firestore's 1 MB document limit. */
export const MAX_TRANSACTIONS = 1500;

/**
 * The parts of an Account Set the app uses: accounts with balances, transactions newest first, and error messages
 * to show (from v2's errlist, or v1's deprecated errors).
 */
export function normalize(set) {
  const connections = new Map((Array.isArray(set?.connections) ? set.connections : []).map((c) => [c.conn_id, c]));
  const accounts = (Array.isArray(set?.accounts) ? set.accounts : []).map((a) => {
    const conn = connections.get(a['conn_id']);
    return {
      id: str(a.id),
      name: str(a.name, 100),
      institution: str(conn?.name ?? conn?.org_name ?? a.org?.name ?? '', 100),
      currency: str(a.currency, 10) || 'USD',
      balance: num(a.balance),
      available: a['available-balance'] === undefined || a['available-balance'] === null ? null : num(a['available-balance']),
      balanceDate: num(a['balance-date']),
    };
  });
  const transactions = (Array.isArray(set?.accounts) ? set.accounts : [])
    .flatMap((a) =>
      (Array.isArray(a.transactions) ? a.transactions : []).map((t) => {
        const posted = num(t.posted);
        return {
          id: str(t.id),
          account: str(a.id),
          posted: posted || num(t.transacted_at),
          amount: num(t.amount),
          description: str(t.description || t.payee || t.memo),
          pending: t.pending === true || posted === 0,
        };
      }),
    )
    .sort((x, y) => y.posted - x.posted)
    .slice(0, MAX_TRANSACTIONS);
  const errors = [
    ...new Set([
      ...(Array.isArray(set?.errlist) ? set.errlist.map((e) => str(e?.msg, 300)) : []),
      ...(Array.isArray(set?.errors) ? set.errors.map((e) => str(e, 300)) : []),
    ]),
  ].filter(Boolean);
  return { accounts, transactions, errors };
}
