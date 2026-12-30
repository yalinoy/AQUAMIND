import { initializeApp } from 'firebase-admin/app';
import { getDatabase, ServerValue } from 'firebase-admin/database';
import { setGlobalOptions } from 'firebase-functions';
import { onValueCreated } from 'firebase-functions/database';
import { HttpsError, onCall } from 'firebase-functions/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/scheduler';
import { messageFor, OFFLINE_MESSAGE, offlineAction, sendPush } from './alerts.js';
import { identify, IdentifyError } from './identify.js';

initializeApp();
setGlobalOptions({ region: 'europe-west1', maxInstances: 3 }); // אותו אזור של מסד הנתונים
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const GEMINI_MODEL = defineString('GEMINI_MODEL', { default: 'gemini-3.8-flash' });
const db = () => getDatabase();

export const identifyPlant = onCall({ secrets: [GEMINI_API_KEY], timeoutSeconds: 60 }, async (req) => {
  const day = new Date().toISOString().slice(0, 10);
  const use = async (uid) => (await db().ref(`usage/${uid}/${day}`).transaction((n) => (n ?? 0) + 1)).snapshot.val();
  try {
    return await identify({ uid: req.auth?.uid, image: req.data?.image, use, key: GEMINI_API_KEY.value(), model: GEMINI_MODEL.value(), fetch });
  } catch (e) {
    throw e instanceof IdentifyError ? new HttpsError(e.code, e.message) : e;
  }
});

async function notify(board, message) {
  const members = Object.keys((await db().ref(`boards/${board}/members`).get()).val() ?? {});
  const owners = new Map();
  for (const uid of members) {
    const push = (await db().ref(`users/${uid}/push`).get()).val() ?? {};
    for (const [id, p] of Object.entries(push)) owners.set(p.token, `users/${uid}/push/${id}`);
  }
  if (!owners.size) return;
  const dead = await sendPush([...owners.keys()], message, fetch);
  await Promise.all(dead.map((t) => db().ref(owners.get(t)).remove()));
}

export const onEvent = onValueCreated('/boards/{board}/up/{slot}/events/{id}', async ({ params: { board, slot }, data }) => {
  const plant = (await db().ref(`boards/${board}/app/${slot}/plant/name`).get()).val() ?? (slot === 'a' ? 'צמח א׳' : 'צמח ב׳');
  const now = Date.now(), m = messageFor(data.val(), slot, plant, now);
  if (!m) return;
  // רק הראשון שתופס את המפתח שולח
  const { committed } = await db().ref(`notified/${board}/${m.key}`).transaction((last) => (last && now - last < m.quietMs ? undefined : now));
  if (committed) await notify(board, { title: m.title, body: m.body, data: { kit: `${board}_${slot}` } });
});

export const offlineCheck = onSchedule('every 5 minutes', async () => {
  const boards = [...new Set(Object.values((await db().ref('claims').get()).val() ?? {}))];
  for (const board of boards) {
    const [seen, alerted] = await Promise.all([db().ref(`boards/${board}/up/lastSeen`).get(), db().ref(`notified/${board}/offline`).get()]);
    const todo = offlineAction(seen.val(), !!alerted.val(), Date.now());
    if (todo === 'clear') await alerted.ref.remove();
    if (todo === 'alert') { await alerted.ref.set(ServerValue.TIMESTAMP); await notify(board, { ...OFFLINE_MESSAGE, data: { kit: `${board}_a` } }); }
  }
});
