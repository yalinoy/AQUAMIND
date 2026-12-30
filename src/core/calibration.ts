import type { Calibration } from './types';

type Points = Pick<Calibration, 'dry' | 'wet'>;
/** קריאה גולמית לאחוז. סטייה של עד 5% נחתכת, ומעבר לזה הערך נשאר בלתי אפשרי ומסומן כתקלה. */
export function toPercent(raw: number, c: Points): number {
  const p = ((raw - c.dry) / (c.wet - c.dry)) * 100;
  return p <= 0 && p >= -5 ? 0 : p > 100 && p <= 105 ? 100 : p;
}
/** שינוי באחוזים בין שתי קריאות גולמיות. */
export const risePercent = (before: number, after: number, c: Points) => ((after - before) / (c.wet - c.dry)) * 100;

/** חמש קריאות רצופות שההבדל ביניהן קטן מ-2% מטווח החיישן. */
export function isStable(raws: number[], ref: Points): boolean {
  const s = raws.slice(-5);
  return s.length === 5 && s.every(Number.isFinite) && Math.max(...s) - Math.min(...s) < Math.abs(ref.wet - ref.dry) * 0.02;
}
/** ref הוא כיול ברירת המחדל: ממנו יודעים לאיזה כיוון וכמה החיישן אמור לזוז. */
export function calibrationError(dry: number, wet: number, ref: Points): string | null {
  const moved = (wet - dry) / (ref.wet - ref.dry);
  if (!Number.isFinite(moved)) return 'אין קריאה מהחיישן. בדקו שהוא מחובר.';
  if (moved < 0) return 'הקריאה זזה לכיוון ההפוך. ודאו שהתחלתם ביבש וסיימתם ברטוב.';
  if (moved < 0.3) return 'החיישן כמעט לא הרגיש הבדל בין יבש לרטוב. נגבו אותו ונסו שוב.';
  return null;
}
