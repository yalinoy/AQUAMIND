import { isOnline, validMoisture } from './rules';
import type { KitEvent, KitView } from './types';

export type AlertKind = 'offline' | 'tank_empty' | 'no_rise' | 'sensor_fault' | 'daily_limit';
export interface Alert { id: string; kind: AlertKind; kitId: string; plants: string[]; at: number | null }

const TEXT: Record<AlertKind, { title: string; todo: string }> = {
  offline: { title: 'אין קשר עם הבקר', todo: 'בדקו חשמל ו-Wi-Fi. ההשקיה האוטומטית ממשיכה בלי אינטרנט.' },
  tank_empty: { title: 'המיכל ריק', todo: 'מלאו מים. עד אז אין השקיה מהמיכל.' },
  no_rise: { title: 'השקינו והלחות לא עלתה', todo: 'בדקו את הצינור והחיישן, ואז השקו ידנית.' },
  sensor_fault: { title: 'חיישן הלחות לא עונה', todo: 'בדקו שהוא מחובר ונעוץ באדמה.' },
  daily_limit: { title: 'הגענו לתקרת ההשקיה היומית', todo: 'ההשקיה תחזור מחר. אם זה קורה הרבה, בדקו שאין נזילה.' },
};
export const alertText = (k: AlertKind) => TEXT[k];

const lastOf = (k: KitView, t: KitEvent['type'][]) => k.events.find((e) => t.includes(e.type))?.at ?? null;

/** מה שדורש טיפול עכשיו. נסגר לבד כשהבעיה נפתרת. מיכל וחיבור שייכים לבקר, ולכן מופיעים פעם אחת לשני הצמחים. */
export function openAlerts(kits: KitView[], now: number): Alert[] {
  const out = new Map<string, Alert>();
  const add = (k: KitView, kind: AlertKind, at: number | null, shared: boolean) => {
    const id = `${shared ? k.boardId : k.id}:${kind}`;
    const cur = out.get(id);
    if (cur) cur.plants.push(k.plant.name); else out.set(id, { id, kind, kitId: k.id, plants: [k.plant.name], at });
  };
  for (const k of kits) {
    if (!isOnline(k, now)) { add(k, 'offline', k.lastSeen || null, true); continue; }
    if (k.latest.tankEmpty) add(k, 'tank_empty', lastOf(k, ['tank_empty']), true);
    if (k.pausedUntil) continue;
    if (!validMoisture(k.latest.moisture)) add(k, 'sensor_fault', null, false);
    const rise = lastOf(k, ['no_rise']), done = lastOf(k, ['dose_done']);
    if (k.decision.why === 'no_rise' || (rise && rise > (done ?? 0))) add(k, 'no_rise', rise, false);
    if (k.decision.why === 'daily_limit') add(k, 'daily_limit', null, false);
  }
  return [...out.values()];
}

/** תקלות מהשבוע האחרון, החדשה ראשונה. */
export function pastAlerts(kits: KitView[], now: number): { id: string; kind: AlertKind; plant: string; at: number }[] {
  const seen = new Set<string>();
  return kits.flatMap((k) => k.events.flatMap((e) => {
    const kind: AlertKind | null = e.type === 'tank_empty' || e.type === 'no_rise' ? e.type
      : e.type === 'held' && (e.reason === 'sensor_fault' || e.reason === 'daily_limit') ? e.reason : null;
    if (!kind || now - e.at > 7 * 86_400_000) return [];
    const key = kind === 'tank_empty' ? `${k.boardId}:${e.at}` : `${k.id}:${e.id}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: key, kind, plant: k.plant.name, at: e.at }];
  })).sort((a, b) => b.at - a.at).slice(0, 20);
}
