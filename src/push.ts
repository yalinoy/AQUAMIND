import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import type { Db } from './cloud/db';

export type PushState = 'on' | 'off' | 'denied' | 'needs_build' | 'failed';
export const PUSH_TEXT: Record<PushState, string> = {
  on: 'התראות יגיעו לטלפון הזה גם כשהאפליקציה סגורה.',
  off: 'קבלו הודעה כשהמיכל ריק או כשמשהו לא עובד, גם כשהאפליקציה סגורה.',
  denied: 'ההתראות חסומות. אפשר להפעיל אותן בהגדרות האייפון, תחת AquaMind.',
  needs_build: 'התראות עובדות רק בגרסה המותקנת של האפליקציה, לא ב-Expo Go.',
  failed: 'ההרשמה להתראות נכשלה. בדקו את החיבור ונסו שוב.',
};
const projectId = (): string | undefined => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
const supported = () => Platform.OS !== 'web' && Device.isDevice && Constants.executionEnvironment !== 'storeClient' && !!projectId();
// נטען רק בגרסה מותקנת. ב-Expo Go עצם הטעינה מציגה אזהרות
const lib = async () => require('expo-notifications') as typeof import('expo-notifications');

/** ask=false בודק בשקט, בלי להקפיץ את חלון ההרשאה של אייפון. */
export async function registerPush(db: Db, uid: string, ask: boolean): Promise<PushState> {
  if (!supported()) return 'needs_build';
  try {
    const N = await lib();
    let p = await N.getPermissionsAsync();
    if (!p.granted && ask && p.canAskAgain) p = await N.requestPermissionsAsync();
    if (!p.granted) return p.canAskAgain ? 'off' : 'denied';
    const token = (await N.getExpoPushTokenAsync({ projectId: projectId() })).data;
    await db.update({ [`users/${uid}/push/${token.replace(/[^A-Za-z0-9_-]/g, '_')}`]: { token, at: Date.now() } });
    return 'on';
  } catch { return 'failed'; }
}
/** ביציאה מהחשבון הטלפון מפסיק לקבל את ההתראות שלו. */
export async function removePush(db: Db, uid: string) {
  if (!supported()) return;
  try {
    const token = (await (await lib()).getExpoPushTokenAsync({ projectId: projectId() })).data;
    await db.update({ [`users/${uid}/push/${token.replace(/[^A-Za-z0-9_-]/g, '_')}`]: null });
  } catch { /* אין רשת: הטוקן יימחק כשהשליחה אליו תיכשל */ }
}
/** מציג התראות גם כשהאפליקציה פתוחה, ופותח את הצמח שלוחצים עליו. */
export function listenPush(open: (kitId: string) => void): () => void {
  if (!supported()) return () => {};
  let off = () => {}, dead = false;
  lib().then((N) => {
    if (dead) return;
    N.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });
    const go = (r: { notification: { request: { content: { data?: Record<string, unknown> | null } } } } | null) => { const id = r?.notification.request.content.data?.kit; if (typeof id === 'string') open(id); };
    go(N.getLastNotificationResponse());
    const sub = N.addNotificationResponseReceivedListener(go);
    off = () => sub.remove();
  }).catch(() => {});
  return () => { dead = true; off(); };
}
