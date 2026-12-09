// Firebase setup — fill in .env.local from your Firebase project settings (see .env.example and the README).
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFunctions, type Functions } from 'firebase/functions';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from 'firebase/firestore';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/** False until .env.local has the project's keys; the app shows setup instructions instead of crashing. */
export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

// Only touched after the firebaseConfigured check in App.
export const app = (firebaseConfigured ? initializeApp(config) : null) as FirebaseApp;
export const auth = (firebaseConfigured ? getAuth(app) : null) as Auth;
// - ignoreUndefinedProperties: optional fields (like a log entry's note) can be undefined; Firestore rejects those otherwise.
// - persistentLocalCache: keeps a copy on the device, so the app opens and saves with no signal and syncs later.
export const db = (firebaseConfigured
  ? initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  : null) as Firestore;
// Cloud Functions (functions/): the bank connection runs there, so SimpleFIN's access link never reaches the device.
export const functions = (firebaseConfigured ? getFunctions(app) : null) as Functions;
