const HOUR = 3600_000;
export const OFFLINE_MS = 10 * 60_000;

/** איזו הודעה לשלוח על אירוע מהבקר, או null. key מונע כפילות, כי שני הצמחים מדווחים על אותו מיכל. */
export function messageFor(event, slot, plant, now) {
  if (!event || typeof event.at !== 'number' || now - event.at > HOUR) return null; // אירוע ישן שהגיע אחרי ניתוק
  if (event.type === 'tank_empty') return { key: 'tank_empty', quietMs: 10 * 60_000, title: 'המיכל ריק', body: 'מלאו מים. עד אז אין השקיה מהמיכל.' };
  if (event.type === 'no_rise') return { key: `${slot}_no_rise`, quietMs: 6 * HOUR, title: `${plant}: המים לא מגיעים`, body: 'השקינו והלחות לא עלתה. בדקו את הצינור והחיישן.' };
  if (event.type === 'held' && event.reason === 'sensor_fault') return { key: `${slot}_sensor`, quietMs: 6 * HOUR, title: `${plant}: חיישן הלחות לא עונה`, body: 'ההשקיה האוטומטית עצרה. בדקו שהחיישן מחובר.' };
  if (event.type === 'held' && event.reason === 'daily_limit') return { key: `${slot}_limit`, quietMs: 12 * HOUR, title: `${plant}: תקרת ההשקיה היומית`, body: 'ההשקיה תחזור מחר. בדקו שאין נזילה.' };
  return null;
}
export const OFFLINE_MESSAGE = { title: 'אין קשר עם הבקר', body: 'בדקו חשמל ו-Wi-Fi. ההשקיה האוטומטית ממשיכה בלי אינטרנט.' };

/** מה לעשות עם בקר בבדיקת החיבור: 'alert', ‏'clear' או null. בקר שמעולם לא התחבר לא מתריע. */
export function offlineAction(lastSeen, alerted, now) {
  if (typeof lastSeen !== 'number') return null;
  const off = now - lastSeen > OFFLINE_MS;
  return off && !alerted ? 'alert' : !off && alerted ? 'clear' : null;
}

/** שולח דרך Expo, ומחזיר את הטוקנים שכבר לא קיימים. */
export async function sendPush(tokens, message, fetch) {
  const dead = [];
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch.map((to) => ({ to, sound: 'default', ...message }))),
    });
    if (!res.ok) { console.error('expo push', res.status, (await res.text()).slice(0, 300)); continue; }
    const { data = [] } = await res.json();
    data.forEach((t, j) => { if (t.status === 'error') { console.error('expo ticket', t.message); if (t.details?.error === 'DeviceNotRegistered') dead.push(batch[j]); } });
  }
  return dead;
}
