// Turning push notifications on and off for this phone (Settings → Notifications). The phone gets a token from
// Firebase Cloud Messaging, saved under users/{uid}/devices so functions/notify.js can push to it. The service
// worker's push handler (public/push-handler.js) shows what arrives.
import { deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { app, db, functions } from '../firebase';
import { patchData } from './patch';
import { notifyPrefsFromDoc } from './parse';
import type { NotifyPrefs } from '../engine/alerts';

export type PushSupport =
  | 'ok'
  /** iPhone or iPad in Safari: web push works only once the app is on the Home Screen. */
  | 'install-first'
  /** This browser can't do web push. */
  | 'unsupported';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export async function pushSupport(): Promise<PushSupport> {
  if (isIos() && !standalone()) return 'install-first';
  if (!('serviceWorker' in navigator) || !('Notification' in window) || !('PushManager' in window)) return 'unsupported';
  const { isSupported } = await import('firebase/messaging');
  return (await isSupported()) ? 'ok' : 'unsupported';
}

/** A short, safe document id for a token. */
async function idFor(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const STORED = 'punchcard.pushDevice';
const remembered = () => {
  try {
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
};
const remember = (id: string | null) => {
  try {
    if (id) localStorage.setItem(STORED, id);
    else localStorage.removeItem(STORED);
  } catch {
    // Private mode: the server copy is what counts.
  }
};

/** A name for this phone in the list ("iPhone", "Android", "Windows"). */
const label = () => {
  const ua = navigator.userAgent;
  return /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) || isIos() ? 'iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac/i.test(ua) ? 'Mac' : 'Browser';
};

async function token(): Promise<string> {
  const { getMessaging, getToken } = await import('firebase/messaging');
  const registration = await navigator.serviceWorker.ready;
  // No vapidKey: Firebase's default web push key for the project is used.
  return getToken(getMessaging(app), { serviceWorkerRegistration: registration });
}

/** Asks permission (it must follow a tap) and signs this phone up. Returns false if they said no. */
export async function enablePush(uid: string): Promise<boolean> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return false;
  const t = await token();
  const id = await idFor(t);
  await setDoc(doc(db, 'users', uid, 'devices', id), { token: t, label: label(), added: serverTimestamp(), seen: serverTimestamp() });
  remember(id);
  // Save the phone's time zone with the settings, so quiet hours and "today" match where they are.
  await saveNotifyPrefs(uid, { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  return true;
}

/** Stops notifications on this phone. */
export async function disablePush(uid: string): Promise<void> {
  const id = remembered();
  try {
    const { deleteToken, getMessaging } = await import('firebase/messaging');
    await deleteToken(getMessaging(app));
  } catch (e) {
    console.error('deleteToken failed', e);
  }
  if (id) await deleteDoc(doc(db, 'users', uid, 'devices', id));
  remember(null);
}

/** Whether this phone is signed up: permission given and its device saved. */
export const pushEnabledHere = () => 'Notification' in window && Notification.permission === 'granted' && !!remembered();

/**
 * On each launch, if this phone is signed up: refresh its token (FCM rotates them now and then) and its time zone.
 * Quietly does nothing otherwise.
 */
export async function refreshPush(uid: string): Promise<void> {
  if (!pushEnabledHere() || (await pushSupport()) !== 'ok') return;
  const t = await token();
  const id = await idFor(t);
  const old = remembered();
  await setDoc(doc(db, 'users', uid, 'devices', id), { token: t, label: label(), seen: serverTimestamp() }, { merge: true });
  if (old && old !== id) await deleteDoc(doc(db, 'users', uid, 'devices', old));
  remember(id);
}

/** Sends a test notification to this account's phones. */
export async function sendTestPush(): Promise<{ devices: number; sent: number }> {
  return (await httpsCallable<unknown, { devices: number; sent: number }>(functions, 'notifyTest')({})).data;
}

const prefsRef = (uid: string) => doc(db, 'users', uid, 'config', 'notifications');

export function watchNotifyPrefs(uid: string, onData: (p: NotifyPrefs) => void, onError: (e: Error) => void) {
  return onSnapshot(prefsRef(uid), (snap) => onData(notifyPrefsFromDoc(snap.data())), onError);
}

export function saveNotifyPrefs(uid: string, patch: Partial<NotifyPrefs>): Promise<void> {
  const { data, fields } = patchData(patch);
  return setDoc(prefsRef(uid), data, { mergeFields: fields });
}

/** Tapping a notification while the app is open: the service worker asks it to go to that screen. */
export function listenForPushTaps(): () => void {
  const sw = navigator.serviceWorker;
  if (!sw) return () => {};
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === 'open-route' && typeof e.data.route === 'string' && e.data.route.startsWith('#/')) window.location.hash = e.data.route;
  };
  sw.addEventListener('message', onMessage);
  return () => sw.removeEventListener('message', onMessage);
}
