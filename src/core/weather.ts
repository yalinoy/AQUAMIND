import type { Placement } from './types';

export type Sky = 'clear' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';
export interface Day { date: string; sky: Sky; max: number; min: number; rain: number | null }
export interface Forecast { fetchedAt: number; now: { temp: number; sky: Sky; day: boolean }; days: Day[]; sample?: boolean }
export interface City { name: string; lat: number; lon: number }
/** ספק התחזית ניתן להחלפה: Open-Meteo חינמי רק לשימוש לא מסחרי. */
export interface WeatherProvider { fetch(c: City): Promise<Forecast>; search(q: string): Promise<City[]>; credit: string }

export const skyText: Record<Sky, string> = {
  clear: 'בהיר', partly: 'מעונן חלקית', cloud: 'מעונן', fog: 'ערפל', rain: 'גשם', snow: 'שלג', storm: 'סופת רעמים',
};
export function skyOf(code: number): Sky {
  if (code >= 95) return 'storm';
  if (code === 85 || code === 86 || (code >= 71 && code <= 77)) return 'snow';
  if (code >= 51) return 'rain';
  if (code >= 45) return 'fog';
  return code === 3 ? 'cloud' : code >= 1 ? 'partly' : 'clear';
}

const num = (v: unknown): number => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('תחזית לא תקינה'); return v; };

export function parseForecast(json: any, at: number): Forecast {
  const c = json?.current, d = json?.daily;
  if (!c || !Array.isArray(d?.time) || d.time.length === 0) throw new Error('תחזית לא תקינה');
  return {
    fetchedAt: at,
    now: { temp: Math.round(num(c.temperature_2m)), sky: skyOf(num(c.weather_code)), day: c.is_day !== 0 },
    days: d.time.map((date: string, i: number) => {
      const rain = d.precipitation_probability_max?.[i];
      return {
        date, sky: skyOf(num(d.weather_code?.[i])),
        max: Math.round(num(d.temperature_2m_max?.[i])), min: Math.round(num(d.temperature_2m_min?.[i])),
        rain: typeof rain === 'number' ? Math.round(rain) : null,
      };
    }),
  };
}

export const dayName = (date: string, i: number) =>
  i === 0 ? 'היום' : i === 1 ? 'מחר' : ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][new Date(`${date}T12:00:00`).getDay()];

/** מה התחזית אומרת לצמח. ההשקיה עצמה נקבעת רק לפי לחות הקרקע. */
export function plantAdvice(f: Forecast, where: Placement): string {
  const soon = f.days.slice(0, 3);
  const at = (d: Day) => { const n = dayName(d.date, f.days.indexOf(d)); return n === 'היום' || n === 'מחר' ? n : `ביום ${n}`; };
  const hot = soon.find((d) => d.max >= 33), cold = soon.find((d) => d.min <= 6), rain = soon.find((d) => (d.rain ?? 0) >= 60);
  if (where === 'outdoor') {
    if (rain) return `צפוי גשם ${at(rain)}. ודאו שלעציץ יש ניקוז.`;
    if (cold) return `קר ${at(cold)}, עד ${cold.min}°. כדאי להכניס את הצמח ללילה.`;
    if (hot) return `חם ${at(hot)}, עד ${hot.max}°. הקרקע תתייבש מהר יותר.`;
    return 'אין מזג אוויר קיצוני בימים הקרובים.';
  }
  if (hot) return `חם ${at(hot)}, עד ${hot.max}°. הרחיקו את הצמח מחלון שמשי.`;
  if (cold) return `לילה קר ${at(cold)}, ${cold.min}°. הרחיקו את הצמח מחלון פתוח.`;
  return 'הצמח בבית, ומזג האוויר לא צפוי להפריע לו.';
}
