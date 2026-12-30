import { isOnline, level, validMoisture } from './rules';
import type { KitView, MoisturePoint, PlantKind, Profile, Reading, SensorId } from './types';

const HOUR = 3600_000;

/** כמה אחוזים הקרקע מאבדת בשעה, מאז ההשקיה האחרונה. null כשאין בסיס לחישוב. */
export function dryRate(h: MoisturePoint[], now: number): number | null {
  let start = h.length - 1;
  while (start > 0 && h[start - 1].moisture >= h[start].moisture - 0.05) start--;
  const s = h.slice(start);
  const last = s.at(-1);
  if (!last || last.at - s[0].at < 6 * HOUR || now - last.at > 3 * HOUR) return null;
  // רגרסיה ליניארית: פחות רגישה לרעש מאשר שתי נקודות
  const mx = s.reduce((a, p) => a + p.at, 0) / s.length;
  const my = s.reduce((a, p) => a + p.moisture, 0) / s.length;
  const slope = s.reduce((a, p) => a + (p.at - mx) * (p.moisture - my), 0) / s.reduce((a, p) => a + (p.at - mx) ** 2, 0);
  const perHour = -slope * HOUR;
  return perHour > 0.02 ? perHour : null;
}

/** שעות עד שהקרקע תגיע לסף, לפי הירידה מאז ההשקיה האחרונה. null כשאין בסיס לתחזית. */
export function hoursUntilDry(h: MoisturePoint[], min: number, now: number): number | null {
  const rate = dryRate(h, now);
  const last = h.at(-1);
  return rate && last ? Math.max(0, (last.moisture - min) / rate - (now - last.at) / HOUR) : null;
}

/** ההיסטוריה נשמרת פעם בשעה, ולכן מוסיפים את המדידה החיה בסוף. */
export function withLatest(k: KitView): MoisturePoint[] {
  if (k.pausedUntil) return k.history;
  const { at, moisture } = k.latest;
  return validMoisture(moisture) && at > (k.history.at(-1)?.at ?? 0) ? [...k.history, { at, moisture }] : k.history;
}

/** 0 = זקוף, 1 = נבול. הדמיה לפי לחות הקרקע בלבד, לא מדידה של בריאות הצמח. */
export function plantStress(m: number, p: Profile): number {
  if (!validMoisture(m) || m >= p.minMoisture) return 0;
  return Math.min(1, (p.minMoisture - m) / (p.minMoisture * 0.7));
}

export type InsightKind = 'offline' | 'paused' | 'fault' | 'running' | 'tank' | 'no_rise' | 'dry' | 'wet' | 'ok';
export interface Insight { kind: InsightKind; tone: 'good' | 'info' | 'warn'; title: string; detail: string }

function eta(hours: number): string {
  if (hours < 1.5) return 'בשעה הקרובה';
  if (hours < 20) return `בעוד כ-${Math.round(hours)} שעות`;
  const d = Math.round(hours / 24);
  return d <= 1 ? 'בעוד כיום' : d === 2 ? 'בעוד כיומיים' : `בעוד כ-${d} ימים`;
}

export function insight(k: KitView, now: number): Insight {
  const m = k.latest.moisture;
  if (!k.lastSeen) return { kind: 'offline', tone: 'warn', title: 'הערכה עוד לא התחברה', detail: 'חברו אותה לחשמל וודאו שה-Wi-Fi דלוק. המדידה הראשונה תופיע כאן.' };
  if (!isOnline(k, now)) return { kind: 'offline', tone: 'warn', title: 'אין קשר עם הערכה', detail: 'הנתונים כאן ישנים. ההשקיה האוטומטית ממשיכה לעבוד בערכה. בדקו שהיא מחוברת לחשמל ול-Wi-Fi.' };
  if (k.running) return { kind: 'running', tone: 'info', title: 'משקה עכשיו', detail: k.running.auto ? 'השקיה אוטומטית, כי הקרקע ירדה מתחת לסף.' : 'אפשר לעצור בכל רגע.' };
  if (k.pausedUntil && k.pausedUntil > now) return { kind: 'paused', tone: 'info', title: 'ההשקיה מושהית לכיול', detail: 'היא תחזור לבד בסוף הכיול, או אחרי 10 דקות.' };
  if (!validMoisture(m)) return { kind: 'fault', tone: 'warn', title: 'חיישן הלחות לא עונה', detail: 'ההשקיה עצרה עד שתחזור קריאה תקינה. בדקו שהחיישן מחובר ונעוץ באדמה.' };
  if (k.latest.tankEmpty) return { kind: 'tank', tone: 'warn', title: 'המיכל ריק', detail: 'מלאו מים. עד אז אין השקיה מהמיכל.' };
  const noRise = k.events.find((e) => e.type === 'no_rise');
  const lastDose = k.events.find((e) => e.type === 'dose_done');
  if (noRise && (!lastDose || lastDose.at < noRise.at)) return { kind: 'no_rise', tone: 'warn', title: 'המים לא מגיעים לצמח', detail: 'השקינו והלחות לא עלתה. בדקו את הצינור ואת החיישן, ואז השקו ידנית כדי לבדוק.' };
  const lv = level(k);
  if (lv === 'dry') return { kind: 'dry', tone: 'warn', title: 'הצמח צמא', detail: `לחות הקרקע ${Math.round(m)}%, מתחת לסף של ${k.profile.minMoisture}%.` };
  if (lv === 'wet') return { kind: 'wet', tone: 'info', title: 'הקרקע רטובה מדי', detail: 'לא נשקה עד שהיא תתייבש קצת.' };
  const h = hoursUntilDry(withLatest(k), k.profile.minMoisture, now);
  return { kind: 'ok', tone: 'good', title: 'הכול טוב', detail: h === null ? 'לחות הקרקע בטווח.' : `ההשקיה הבאה צפויה ${eta(h)}.` };
}

type Range = [number, number];
// טווחי נוחות כלליים לתצוגה בלבד. צריך לאמת מול מקור אגרונומי לפני מכירה.
const COMFORT: Record<PlantKind, { airTemp: Range; soilTemp: Range; airHumidity: Range; light: Range }> = {
  basil: { airTemp: [18, 30], soilTemp: [16, 28], airHumidity: [40, 70], light: [5000, 50000] },
  monstera: { airTemp: [18, 30], soilTemp: [16, 28], airHumidity: [50, 80], light: [1500, 20000] },
  pothos: { airTemp: [17, 30], soilTemp: [15, 28], airHumidity: [40, 75], light: [800, 15000] },
  aloe: { airTemp: [13, 32], soilTemp: [12, 30], airHumidity: [20, 60], light: [5000, 60000] },
};
export interface SensorRow { id: SensorId; label: string; value: string; state: 'low' | 'ok' | 'high' | 'fault'; note: string }

const NOTES: Record<SensorId, { label: string; low: string; ok: string; high: string }> = {
  airTemp: { label: 'חום האוויר', low: 'קר לו. הרחיקו מחלון פתוח', ok: 'נעים לו', high: 'חם לו. הרחיקו משמש ישירה' },
  soilTemp: { label: 'חום האדמה', low: 'האדמה קרה, הצמיחה תאט', ok: 'טוב לשורשים', high: 'האדמה חמה, הזיזו לצל' },
  airHumidity: { label: 'לחות האוויר', low: 'האוויר יבש לו', ok: 'נוח לו', high: 'לח מדי, כדאי לאוורר' },
  light: { label: 'אור', low: 'מעט אור. קרבו לחלון', ok: 'מספיק אור', high: 'הרבה אור, עלים עלולים להישרף' },
};
const LIMITS: Record<SensorId, Range> = { airTemp: [-30, 70], soilTemp: [-30, 70], airHumidity: [0, 100], light: [0, 200000] };

const ALL: SensorId[] = ['light', 'airTemp', 'airHumidity', 'soilTemp'];
/** רק חיישנים שמחוברים. חיישן שמחובר ולא עונה מוצג כתקלה. */
export function sensorFeedback(r: Reading, kind: PlantKind, hour: number, installed: SensorId[] = ALL): SensorRow[] {
  return ALL.filter((id) => installed.includes(id)).map((id) => {
    const v = r[id];
    const n = NOTES[id];
    if (v === null || !Number.isFinite(v) || v < LIMITS[id][0] || v > LIMITS[id][1]) return { id, label: n.label, value: '--', state: 'fault', note: 'אין קריאה מהחיישן' };
    const value = id === 'light' ? `${Math.round(v).toLocaleString('en-US')} לוקס` : id === 'airHumidity' ? `${Math.round(v)}%` : `${v.toFixed(1)}°`;
    if (id === 'light' && (hour < 9 || hour >= 16)) return { id, label: n.label, value, state: 'ok', note: 'נבדוק שוב באור יום' };
    const [lo, hi] = COMFORT[kind][id];
    const state = v < lo ? 'low' : v > hi ? 'high' : 'ok';
    return { id, label: n.label, value, state, note: n[state] };
  });
}
