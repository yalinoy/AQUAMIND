import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp } from 'firebase/app';
import * as auth from 'firebase/auth';
import { connectDatabaseEmulator, get, getDatabase, limitToLast, onValue, orderByChild, orderByKey, query, ref, update } from 'firebase/database';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { Platform } from 'react-native';
import type { Db } from './db';

// מפתחות הווב של Firebase אינם סוד. מה שמגן על הנתונים הוא firebase/database.rules.json.
const app = initializeApp({
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
});
// הפונקציה קיימת רק בגרסת React Native של החבילה, ולא בטיפוסים
const persist = (auth as unknown as { getReactNativePersistence?: (s: typeof AsyncStorage) => auth.Persistence }).getReactNativePersistence;
const user = Platform.OS !== 'web' && persist ? auth.initializeAuth(app, { persistence: persist(AsyncStorage) }) : auth.getAuth(app);
user.languageCode = 'he';
const database = getDatabase(app);
if (process.env.EXPO_PUBLIC_FIREBASE_EMULATOR) { // לבדיקות אוטומטיות בלבד
  auth.connectAuthEmulator(user, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(database, '127.0.0.1', 9000);
}

let online = false, offset = 0;
onValue(ref(database, '.info/connected'), (s) => { online = s.val() === true; });
onValue(ref(database, '.info/serverTimeOffset'), (s) => { offset = Number(s.val()) || 0; });

export const db: Db = {
  connected: () => online,
  offset: () => offset,
  get: async (path) => (await get(ref(database, path))).val(),
  update: (values) => update(ref(database), values),
  watch(path, cb, opts) {
    const r = ref(database, path);
    return onValue(opts ? query(r, opts.by ? orderByChild(opts.by) : orderByKey(), limitToLast(opts.last)) : r, (s) => cb(s.val()), () => cb(null));
  },
};

export const onUser = (cb: (u: { uid: string; email: string } | null) => void) => auth.onAuthStateChanged(user, (u) => cb(u && { uid: u.uid, email: u.email ?? '' }));
export const signOut = () => auth.signOut(user);

const ERRORS: Record<string, string> = {
  'auth/invalid-email': 'כתובת המייל לא תקינה',
  'auth/invalid-credential': 'המייל או הסיסמה לא נכונים',
  'auth/wrong-password': 'המייל או הסיסמה לא נכונים',
  'auth/user-not-found': 'המייל או הסיסמה לא נכונים',
  'auth/email-already-in-use': 'כבר יש חשבון עם המייל הזה. נסו להתחבר',
  'auth/weak-password': 'הסיסמה צריכה לפחות 6 תווים',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
  'auth/too-many-requests': 'יותר מדי ניסיונות. חכו כמה דקות',
};
const attempt = async (f: () => Promise<unknown>): Promise<string | null> => {
  try { await f(); return null; } catch (e) { return ERRORS[(e as { code?: string }).code ?? ''] ?? 'משהו השתבש. נסו שוב'; }
};
export const signIn = (email: string, password: string) => attempt(() => auth.signInWithEmailAndPassword(user, email.trim(), password));
export const signUp = (email: string, password: string) => attempt(() => auth.createUserWithEmailAndPassword(user, email.trim(), password));
export const resetPassword = (email: string) => attempt(() => auth.sendPasswordResetEmail(user, email.trim()));

const identifyPlant = httpsCallable<{ image: string }, unknown>(getFunctions(app, 'europe-west1'), 'identifyPlant', { timeout: 60_000 });
export const identify = async (image: string) => (await identifyPlant({ image })).data;
