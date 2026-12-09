// Calls to the bank Cloud Functions (functions/index.js). Results land in users/{uid}/bank/snapshot, which
// UserDataProvider watches, so these only report success or a message to show.
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from '../firebase';

export interface SyncResult {
  /** Refreshed under an hour ago: SimpleFIN allows about 24 refreshes a day. */
  skipped?: boolean;
  /** When a refresh is allowed again (epoch ms), when skipped. */
  nextAt?: number;
}

const call = async <T,>(name: string, data?: unknown): Promise<T> => {
  try {
    return (await httpsCallable<unknown, T>(functions, name)(data)).data;
  } catch (e) {
    const err = e as FunctionsError;
    // Messages from our functions are written for people; anything else (not deployed, offline) gets a plain one.
    const ours = ['invalid-argument', 'failed-precondition', 'permission-denied', 'unavailable', 'unauthenticated'].includes(err.code?.replace('functions/', '') ?? '');
    if (err.code === 'functions/not-found' || err.code === 'functions/internal') {
      throw new Error("The bank connection isn't set up on the server yet (Cloud Functions not deployed).");
    }
    throw new Error(ours && err.message ? err.message : "Couldn't reach the server. Check your connection and try again.");
  }
};

export const connectBank = (setupToken: string) => call<unknown>('bankConnect', { setupToken });
export const syncBank = () => call<SyncResult>('bankSync');
export const disconnectBank = () => call<unknown>('bankDisconnect');
