import { beforeEach, describe, expect, it } from 'vitest';
import { calibrationError, isStable, toPercent } from '../src/core/calibration';
import { learnDose, tankForecast, tripVerdict } from '../src/core/learn';
import { SimStore } from '../src/sim/SimStore';
import type { DoseResult } from '../src/core/types';

const T0 = new Date(2026, 11, 30, 10, 0, 0).getTime();
const DAY = 86_400_000;
let now: number;
let s: SimStore;
const kit = (id = 'kit1') => s.getKits().find((k) => k.id === id)!;
const advance = (sec: number) => { for (let i = 0; i < sec; i++) { now += 1000; s.tick(); } };
beforeEach(() => { now = T0; s = new SimStore(() => now); s.debug('kit1', { moisture: 45 }); s.tick(); });

describe('כיול', () => {
  it('ממיר נכון גם כשהקריאה יורדת עם הלחות', () => {
    expect(toPercent(2250, { dry: 3200, wet: 1300 })).toBeCloseTo(50);
    expect(toPercent(28, { dry: 4, wet: 52 })).toBeCloseTo(50);
  });
  it('סטייה קטנה נחתכת, קריאה בלתי אפשרית נשארת תקלה', () => {
    expect(toPercent(51.9 + 1, { dry: 4, wet: 52 })).toBe(100);
    expect(toPercent(-10, { dry: 4, wet: 52 })).toBeLessThan(0);
    expect(toPercent(NaN, { dry: 4, wet: 52 })).toBeNaN();
  });
  it('דוחה כיול כשהחיישן לא הרגיש הבדל', () => {
    expect(calibrationError(20, 20.5, { dry: 4, wet: 52 })).not.toBeNull();
    expect(calibrationError(4, 52, { dry: 4, wet: 52 })).toBeNull();
  });
  it('מחכה שהקריאה תתייצב', () => {
    expect(isStable([10, 20, 30, 40, 50], { dry: 4, wet: 52 })).toBe(false);
    expect(isStable([50, 50.2, 50.1, 50, 50.1], { dry: 4, wet: 52 })).toBe(true);
    expect(isStable([50], { dry: 4, wet: 52 })).toBe(false);
  });
  it('בזמן כיול אין השקיה, גם כשהחיישן באוויר וקורא יבש', () => {
    s.sendPause('kit1'); advance(1);
    expect(kit().pausedUntil).toBeGreaterThan(now);
    s.debug('kit1', { probe: 'air' });
    const c = s.sendDose('kit1', 'tank');
    advance(60);
    expect(kit().latest.moisture).toBe(0);
    expect(kit().running).toBeNull();
    expect(kit().commands.find((x) => x.id === c.id)).toMatchObject({ status: 'rejected', reason: 'paused' });
  });
  it('השהיה עוצרת מנה פעילה', () => {
    s.sendDose('kit1', 'tank'); advance(1);
    expect(kit().running).not.toBeNull();
    s.sendPause('kit1'); advance(1);
    expect(kit().running).toBeNull();
  });
  it('אם האפליקציה נסגרה באמצע, ההשקיה חוזרת לבד', () => {
    s.sendPause('kit1'); advance(1);
    s.debug('kit1', { moisture: 10 });
    advance(11 * 60);
    expect(kit().pausedUntil).toBeNull();
    expect(kit().events.some((e) => e.type === 'dose_done' && e.auto)).toBe(true);
  });
  it('כיול חדש מתקן את הקריאה וגם את ההיסטוריה', () => {
    s.debug('kit2', { moisture: 26 }); advance(1);
    expect(Math.abs(kit('kit2').latest.moisture - 26)).toBeGreaterThan(3);
    const before = kit('kit2').history[0].moisture;
    s.setCalibration('kit2', { dry: 3100, wet: 1500, at: now }); advance(1);
    expect(kit('kit2').latest.moisture).toBeCloseTo(26, 0);
    expect(kit('kit2').history[0].moisture).not.toBeCloseTo(before, 0);
  });
});

const cal = { dry: 0, wet: 100, at: 0 };
const P = { minMoisture: 30, maxMoisture: 60, doseSec: 5 };
const dose = (seconds: number, rise: number, actuator: 'tank' | 'mains' = 'tank'): DoseResult => ({ at: T0, seconds, actuator, rawBefore: 30, rawAfter: 30 + rise });
describe('מנה לומדת', () => {
  it('ממליצה על מנה שמביאה מהסף לאמצע הטווח', () => {
    expect(learnDose([dose(5, 10), dose(5, 10), dose(4, 8)], cal, P)).toMatchObject({ ok: true, perSec: 2, seconds: 8, capped: false });
  });
  it('לא ממליצה לפני שלוש השקיות, או כשהתוצאות מפוזרות', () => {
    expect(learnDose([dose(5, 10), dose(5, 10)], cal, P)).toEqual({ ok: false, why: 'few', have: 2 });
    expect(learnDose([dose(5, 2), dose(5, 10), dose(5, 20)], cal, P)).toMatchObject({ ok: false, why: 'unstable' });
  });
  it('לא עוברת את מגבלת הבקר, ומתעלמת מהברז ומהשקיות שלא עבדו', () => {
    expect(learnDose([dose(5, 2.5), dose(5, 2.5), dose(5, 2.5)], cal, P)).toMatchObject({ seconds: 10, capped: true });
    expect(learnDose([dose(5, 10, 'mains'), dose(5, 10), dose(5, 10)], cal, P)).toMatchObject({ ok: false, have: 2 });
    expect(learnDose([dose(5, 0), dose(5, 10), dose(5, 10)], cal, P)).toMatchObject({ ok: false, have: 2 });
  });
  it('לומדת מהשקיה אמיתית אחרי שהמים נספגו', () => {
    const n = kit().doses.length;
    s.sendDose('kit1', 'tank'); advance(30);
    expect(kit().doses).toHaveLength(n);
    advance(10 * 60);
    expect(kit().doses).toHaveLength(n + 1);
  });
  it('לא לומדת ממנה שנעצרה או ממדידה לתוך כוס', () => {
    const n = kit().doses.length;
    s.sendDose('kit1', 'tank'); advance(2); s.sendStop('kit1'); advance(11 * 60);
    s.sendDose('kit1', 'tank', true); advance(11 * 60);
    expect(kit().doses).toHaveLength(n);
    expect(kit().events.some((e) => e.type === 'no_rise')).toBe(false);
  });
});

describe('יומן החלטות', () => {
  it('הערכה מסבירה למה היא לא משקה', () => {
    advance(1);
    expect(kit().decision).toMatchObject({ why: 'above_min', threshold: 30 });
    s.debug('kit1', { moisture: 10, tankEmpty: true }); advance(1);
    expect(kit().decision.why).toBe('tank_empty');
  });
  it('השקיה אוטומטית נרשמת עם הלחות שגרמה לה', () => {
    s.debug('kit1', { moisture: 20 }); advance(20);
    const e = kit().events.find((x) => x.type === 'dose_done')!;
    expect(e.auto).toBe(true); expect(e.moisture).toBeCloseTo(20, 0); expect(e.threshold).toBe(30);
  });
  it('סיכום אחד ביום, והשהיה בגלל תקלה נרשמת פעם אחת', () => {
    s.skip(3 * DAY);
    expect(kit().events.filter((e) => e.type === 'check')).toHaveLength(3);
    s.debug('kit1', { moisture: 10, tankEmpty: true }); advance(120);
    expect(kit().events.filter((e) => e.type === 'held')).toHaveLength(1);
  });
});

describe('מים וחופשה', () => {
  const tank = { ml: 1000, mlPerSec: 20, fillMark: 0 };
  it('מחשב ימים לפי ייבוש, מנה וקצב משאבה', () => {
    // 6% ביום / 2% לשנייה = 3 שניות = 60 מ"ל ליום
    const f = tankForecast({ tank, openSec: 20, tankEmpty: false, plants: [{ perSec: 2, dryPerHour: 0.25, hoursToFirst: 48 }] });
    expect(f).toMatchObject({ ok: true, mlLeft: 600, mlPerDay: 60 });
    expect(f.ok && f.days).toBeCloseTo(12);
  });
  it('אומר מה חסר במקום לנחש', () => {
    const p = { perSec: 2, dryPerHour: 0.25, hoursToFirst: 0 };
    const base = { tank, openSec: 0, tankEmpty: false, plants: [p] };
    expect(tankForecast({ ...base, tank: null })).toEqual({ ok: false, why: 'tank' });
    expect(tankForecast({ ...base, plants: [p, { ...p, perSec: null }] })).toEqual({ ok: false, why: 'dose' });
    expect(tankForecast({ ...base, plants: [{ ...p, dryPerHour: null }] })).toEqual({ ok: false, why: 'drying' });
  });
  it('המצוף קובע: מיכל ריק הוא אפס ימים', () => {
    expect(tankForecast({ tank, openSec: 0, tankEmpty: true, plants: [{ perSec: 2, dryPerHour: 0.25, hoursToFirst: 0 }] })).toMatchObject({ mlLeft: 0 });
  });
  it('שומר מרווח ביטחון לחופשה', () => {
    const f = { ok: true as const, days: 10, mlLeft: 600, mlPerDay: 60, overLimit: false };
    expect(tripVerdict(f, 7).level).toBe('ok');
    expect(tripVerdict(f, 9).level).toBe('tight');
    expect(tripVerdict(f, 14)).toMatchObject({ level: 'short', missingMl: 240 });
    expect(tripVerdict({ ...f, overLimit: true }, 2).level).toBe('short');
  });
  it('הסימולטור מסכים עם התחזית', () => {
    s.setTank('kit1', { ml: 1000, mlPerSec: 20, fillMark: kit().openSec });
    s.setProfile('kit1', { minMoisture: 30, maxMoisture: 60, doseSec: 9 });
    s.debug('kit1', { moisture: 30.5 });
    s.skip(10 * DAY);
    // 6% ליום / 1.6 לשנייה * 20 מ"ל = 75 מ"ל ליום
    const used = kit().openSec * 20;
    expect(used).toBeGreaterThan(550); expect(used).toBeLessThan(950);
  });
});

describe('הגנה מהצפה', () => {
  it('שתי השקיות בלי עלייה עוצרות את ההשקיה האוטומטית, והשקיה ידנית שהצליחה מחזירה אותה', () => {
    s.debug('kit1', { moisture: 10, brokenHose: true });
    advance(60 * 60);
    expect(kit().events.filter((e) => e.type === 'dose_done')).toHaveLength(2);
    expect(kit().decision.why).toBe('no_rise');
    s.debug('kit1', { brokenHose: false });
    s.sendDose('kit1', 'tank'); advance(11 * 60);
    expect(kit().decision.why).not.toBe('no_rise');
  });
});

describe('שני צמחים על בקר אחד', () => {
  const D = (hoursToFirst: number) => ({ perSec: 2, dryPerHour: 0.25, hoursToFirst });
  it('שני הצמחים שותים מאותו מיכל', () => {
    const tank = { ml: 600, mlPerSec: 20, fillMark: 0 };
    // 60 מ"ל ליום לכל אחד. השני מתחיל אחרי יומיים: 120 לבד, ואז 480 / 120
    const f = tankForecast({ tank, openSec: 0, tankEmpty: false, plants: [D(0), D(48)] });
    expect(f.ok && f.days).toBeCloseTo(6);
  });
  it('רק ברז אחד פתוח בכל רגע, והשני מחכה לתורו', () => {
    s.debug('kit1', { moisture: 10 }); s.debug('kit2', { moisture: 5 });
    let together = 0;
    for (let i = 0; i < 40; i++) { advance(1); if (kit('kit1').running && kit('kit2').running) together++; }
    expect(together).toBe(0);
    expect(kit('kit1').events.some((e) => e.type === 'dose_done')).toBe(true);
    expect(kit('kit2').events.some((e) => e.type === 'dose_done')).toBe(true);
    expect(kit('kit2').events.some((e) => e.type === 'held')).toBe(false);
  });
  it('מיכל ריק חוסם את שני הצמחים שעליו, ולא את הבקר השני', () => {
    s.debug('kit1', { tankEmpty: true }); advance(1);
    expect(kit('kit2').latest.tankEmpty).toBe(true);
    expect(kit('kit3').latest.tankEmpty).toBe(false);
  });
});
