import { useSyncExternalStore } from 'react';
import type { CloudStore } from './cloud/CloudStore';
import { setStore, sim } from './store';

/** בלי הגדרות Firebase האפליקציה עובדת מול הסימולטור. */
export const cloudReady = !process.env.EXPO_PUBLIC_DEMO && !!process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL;
type Firebase = typeof import('./cloud/firebase');
// נטען רק כשצריך: בהדגמה אין סיבה לאתחל את Firebase
export const firebase = (): Firebase => require('./cloud/firebase');

export type Session = { mode: 'sim' | 'loading' | 'signedOut' } | { mode: 'live'; store: CloudStore; email: string };
let session: Session = { mode: cloudReady ? 'loading' : 'sim' };
const subs = new Set<() => void>();
function set(s: Session) {
  if (session.mode === 'live' && s !== session) session.store.close();
  session = s;
  setStore(s.mode === 'live' ? s.store : sim);
  subs.forEach((f) => f());
}
export const useSession = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => session, () => session);
export const enterDemo = () => set({ mode: 'sim' });
export const leaveDemo = () => { if (cloudReady) set({ mode: 'signedOut' }); };

if (cloudReady) {
  const { CloudStore: Store } = require('./cloud/CloudStore') as typeof import('./cloud/CloudStore');
  firebase().onUser((u) => set(u ? { mode: 'live', store: new Store(firebase().db, u.uid), email: u.email } : { mode: 'signedOut' }));
}
setInterval(() => { if (session.mode === 'live') session.store.tidy(); }, 30_000);
