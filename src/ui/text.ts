import type { Actuator, Command, CommandStatus, Decision, KitEvent, Reason } from '../core/types';


export const reasonText: Record<Reason, string> = {
  tank_empty: 'המיכל ריק. מלאו מים ונסו שוב',
  daily_limit: 'הערכה הגיעה לתקרת ההשקיה היומית',
  busy: 'הערכה משקה עכשיו צמח אחר. נסו שוב בעוד כמה שניות',
  sensor_fault: 'קריאת הלחות לא תקינה. בדקו את החיישן',
  bad_duration: 'אורך המנה לא תקין',
  no_mains: 'הצמח הזה לא מחובר לברז הביתי',
  too_old: 'הפקודה הגיעה מאוחר מדי',
  stopped: 'נעצר לפני הסוף',
  paused: 'ההשקיה מושהית בזמן הכיול',
  no_rise: 'הלחות לא עלתה בשתי ההשקיות האחרונות',
  no_connection: 'אין חיבור לאינטרנט, והפקודה לא נשלחה',
};
const from = (a?: Actuator) => (a === 'mains' ? ' מהברז הביתי' : '');

export function commandText(c: Command, st: CommandStatus): string {
  switch (st) {
    case 'pending': return 'הפקודה נשלחה, מחכה לערכה';
    case 'accepted': return 'הערכה אישרה ומשקה';
    case 'done': return c.reason ? reasonText[c.reason] : 'הושקה';
    case 'rejected': return `לא הושקה: ${c.reason ? reasonText[c.reason] : 'הערכה סירבה'}`;
    case 'expired': return 'לא הושקה: הערכה לא ענתה תוך 30 שניות';
  }
}
const pct = (m?: number) => `${Math.round(m ?? 0)}%`;
/** מה הערכה החליטה ברגע זה, ולמה. */
export function decisionText(d: Decision): string {
  switch (d.why) {
    case 'above_min': return `לא משקה: הלחות ${pct(d.moisture)}, מעל הסף של ${d.threshold}%`;
    case 'busy': return 'מחכה שהצמח השני יסיים, ואז תשקה';
    case 'watering': return 'משקה עכשיו';
    case 'soaking': return 'מחכה 10 דקות שהמים ייספגו, ואז תמדוד שוב';
    case 'tank_empty': return `צריכה להשקות (${pct(d.moisture)}), אבל המיכל ריק`;
    case 'daily_limit': return 'צריכה להשקות, אבל הגיעה לתקרה היומית. תמשיך מחר';
    case 'no_rise': return 'עצרה: הלחות לא עלתה בשתי השקיות. השקו ידנית אחרי שבדקתם את הצינור';
    default: return `לא משקה: ${reasonText[d.why]}`;
  }
}
export function eventText(e: KitEvent): string {
  switch (e.type) {
    case 'dose_done': return `השקיה של ${e.seconds} שנ׳${from(e.actuator)}${e.auto ? `, כי הלחות ירדה ל-${pct(e.moisture)}` : ', לבקשתכם'}`;
    case 'dose_stopped': return `השקיה נעצרה אחרי ${e.seconds} שנ׳`;
    case 'rejected': return `השקיה נדחתה: ${e.reason ? reasonText[e.reason] : ''}`;
    case 'tank_empty': return 'המיכל התרוקן';
    case 'check': return (e.moisture ?? 0) >= (e.threshold ?? 0) ? `בדיקת בוקר: אין צורך להשקות, הלחות ${pct(e.moisture)}` : `בדיקת בוקר: הלחות ${pct(e.moisture)}, מתחת לסף`;
    case 'held': return `לא השקיתי: ${e.reason ? reasonText[e.reason] : ''}`;
    case 'no_rise': return 'הלחות לא עלתה אחרי השקיה. בדקו את הצינור והחיישן';
  }
}
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return 'עכשיו';
  const m = Math.floor(s / 60);
  if (m < 60) return m === 1 ? 'לפני דקה' : `לפני ${m} דק׳`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'אתמול' : `לפני ${d} ימים`;
}
