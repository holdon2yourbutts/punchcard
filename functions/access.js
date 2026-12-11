// Who may use the Cloud Functions. Signing in with Google proves who someone is, not that they belong here: without
// this check anyone who found the site could sign in and spend the Anthropic budget or connect a bank.
//
// ALLOWED_EMAILS is a comma-separated list of Google account emails. The Firebase CLI asks for it on the first
// `deploy:functions` and saves it in functions/.env.<project-id> (gitignored). To change it, edit that file and deploy
// again. An empty list lets nobody in.
import { defineString } from 'firebase-functions/params';
import { HttpsError } from 'firebase-functions/v2/https';

export const allowedEmails = defineString('ALLOWED_EMAILS', {
  description: 'Comma-separated Google account emails allowed to use Punchcard (Claude and the bank connection).',
});

/** The allowed emails, lowercased, from a comma- or space-separated list. */
export function parseAllowed(list) {
  return new Set(
    String(list ?? '')
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Whether a signed-in user's token (or an Admin SDK user record) has a verified email on the list. */
export function isAllowed(user, allowed) {
  const verified = user?.email_verified ?? user?.emailVerified;
  return verified === true && typeof user?.email === 'string' && allowed.has(user.email.toLowerCase());
}

/**
 * The caller's uid, if they're on the list or someone on it shares with them (functions/sharing.js): for Ask Claude,
 * which a partner gets too (with her own daily limit). The bank and the other Claude features stay owner-only.
 */
export async function requireMember(req) {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const token = req.auth.token;
  if (isAllowed(token, parseAllowed(allowedEmails.value()))) return req.auth.uid;
  if (token?.email_verified === true && typeof token.email === 'string') {
    const { getFirestore } = await import('firebase-admin/firestore');
    if ((await getFirestore().doc(`shares/${token.email.toLowerCase()}`).get()).exists) return req.auth.uid;
  }
  throw new HttpsError('permission-denied', "This account isn't allowed to use Punchcard's Claude and bank features.");
}

/** The caller's uid, if they're signed in and on the list; otherwise throws for the app to show. */
export function requireUser(req) {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAllowed(req.auth.token, parseAllowed(allowedEmails.value()))) {
    throw new HttpsError('permission-denied', "This account isn't allowed to use Punchcard's Claude and bank features.");
  }
  return req.auth.uid;
}
