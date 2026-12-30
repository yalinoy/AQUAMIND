import { describe, expect, it } from 'vitest';
import { hoursUntilDry, insight, plantStress, sensorFeedback } from '../src/core/insight';
import { parseForecast, plantAdvice, skyOf, type Forecast } from '../src/core/weather';
import { SimStore } from '../src/sim/SimStore';
import type { KitView } from '../src/core/types';

const T0 = new Date(2026, 11, 30, 12, 0, 0).getTime();
const H = 3600_000;
const base = (): KitView => new SimStore(() => T0).getKits()[0];
const withM = (m: number): KitView => { const k = base(); return { ...k, latest: { ...k.latest, moisture: m } }; };
const series = (f: (h: number) => number, n = 24) => Array.from({ length: n + 1 }, (_, h) => ({ at: T0 - (n - h) * H, moisture: f(h) }));

describe('מתי תידרש השקיה', () => {
  it('מחשב לפי קצב הייבוש האמיתי', () => {
    expect(hoursUntilDry(series((h) => 60 - h * 0.5), 30, T0)).toBeCloseTo(36, 0);
  });
  it('סופר רק מאז ההשקיה האחרונה', () => {
    expect(hoursUntilDry(series((h) => (h < 12 ? 40 - h * 0.5 : 60 - (h - 12) * 0.5)), 30, T0)).toBeCloseTo(48, 0);
  });
  it('לא ממציא תחזית בלי מספיק נתונים, כשהלחות לא יורדת, או כשהנתונים ישנים', () => {
    expect(hoursUntilDry(series((h) => 60 - h, 3), 30, T0)).toBeNull();
    expect(hoursUntilDry(series(() => 50), 30, T0)).toBeNull();
    expect(hoursUntilDry([], 30, T0)).toBeNull();
    expect(hoursUntilDry(series((h) => 60 - h * 0.5), 30, T0 + 10 * H)).toBeNull();
  });
});

describe('המשפט הראשי', () => {
  it('מצב רגיל, יבש ורטוב', () => {
    expect(insight(withM(45), T0).tone).toBe('good');
    expect(insight(withM(20), T0).kind).toBe('dry');
    expect(insight(withM(80), T0).kind).toBe('wet');
  });
  it('ניתוק קודם לכול, כי שאר הנתונים ישנים', () => {
    const k = withM(20);
    expect(insight({ ...k, latest: { ...k.latest, tankEmpty: true } }, T0 + H).kind).toBe('offline');
  });
  it('תקלת חיישן ומיכל ריק לא מוסתרים מאחורי "הכול טוב"', () => {
    expect(insight(withM(-5), T0).kind).toBe('fault');
    const k = withM(45);
    expect(insight({ ...k, latest: { ...k.latest, tankEmpty: true } }, T0).kind).toBe('tank');
  });
  it('השקיה שלא העלתה לחות מוצגת עד ההשקיה המוצלחת הבאה', () => {
    const k = withM(45);
    const bad = { id: 'a', type: 'no_rise' as const, at: T0 - H };
    expect(insight({ ...k, events: [bad] }, T0).kind).toBe('no_rise');
    const good = { id: 'b', type: 'dose_done' as const, at: T0 - 60_000 };
    expect(insight({ ...k, events: [good, bad] }, T0).kind).toBe('ok');
  });
});

describe('אחרי השקיה', () => {
  it('לא מציג תחזית ישנה מלפני ההשקיה', () => {
    const k = withM(45);
    const wet = { ...k, latest: { ...k.latest, at: T0 + 60_000, moisture: 55 } };
    expect(insight(k, T0).detail).toMatch(/צפויה/);
    expect(insight(wet, T0 + 60_000).detail).not.toMatch(/צפויה/);
  });
});

describe('הדמיה ומשוב', () => {
  it('הצמח נובל רק מתחת לסף, ובהדרגה', () => {
    expect(plantStress(45, base().profile)).toBe(0);
    expect(plantStress(30, base().profile)).toBe(0);
    const a = plantStress(20, base().profile), b = plantStress(10, base().profile);
    expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); expect(plantStress(0, base().profile)).toBe(1);
    expect(plantStress(NaN, base().profile)).toBe(0);
  });
  it('מסביר מה כל חיישן אומר', () => {
    const r = { ...base().latest, airTemp: 36, airHumidity: 50, soilTemp: 20, light: 5 };
    const by = (id: string, hour = 12) => sensorFeedback(r, 'basil', hour).find((x) => x.id === id)!;
    expect(by('airTemp').state).toBe('high');
    expect(by('light').state).toBe('low');
    expect(by('light', 22).state).toBe('ok'); // חושך בלילה הוא לא בעיה
  });
  it('חיישן שלא מחובר לא מוצג, וחיישן מחובר ששותק הוא תקלה', () => {
    const rows = sensorFeedback({ ...base().latest, light: null }, 'basil', 12, ['light']);
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('fault');
  });
  it('חיישן מת מוצג כתקלה ולא כאפס', () => {
    const r = { ...base().latest, airTemp: NaN };
    expect(sensorFeedback(r, 'basil', 12).find((x) => x.id === 'airTemp')!.state).toBe('fault');
  });
});

const api = {
  current: { temperature_2m: 17.6, weather_code: 61, is_day: 1 },
  daily: {
    time: ['2026-12-30', '2026-12-31', '2027-01-01'], weather_code: [61, 2, 0],
    temperature_2m_max: [18.2, 19, 34], temperature_2m_min: [11, 12, 5], precipitation_probability_max: [80, null, 5],
  },
};
describe('תחזית', () => {
  it('קוראת תשובה תקינה', () => {
    const f = parseForecast(api, T0);
    expect(f.now).toMatchObject({ temp: 18, sky: 'rain', day: true });
    expect(f.days).toHaveLength(3);
    expect(f.days[1].rain).toBeNull();
  });
  it('זורקת שגיאה על תשובה שבורה במקום להציג זבל', () => {
    expect(() => parseForecast({}, T0)).toThrow();
    expect(() => parseForecast({ ...api, current: { temperature_2m: null } }, T0)).toThrow();
    expect(() => parseForecast({ ...api, daily: { ...api.daily, temperature_2m_max: [1] } }, T0)).toThrow();
  });
  it('ממפה את קודי מזג האוויר', () => {
    expect([0, 2, 3, 45, 55, 65, 75, 81, 86, 95, 97].map(skyOf)).toEqual(
      ['clear', 'partly', 'cloud', 'fog', 'rain', 'rain', 'snow', 'rain', 'snow', 'storm', 'storm']);
  });
  it('העצה תלויה אם הצמח בחוץ או בבית', () => {
    const f: Forecast = parseForecast(api, T0);
    expect(plantAdvice(f, 'outdoor')).toMatch(/גשם/);
    expect(plantAdvice(f, 'indoor')).not.toMatch(/גשם/);
  });
});
