import { risePercent } from './calibration';
import { DAILY_LIMIT_SEC, MAX_DOSE_SEC } from './limits';
import type { Calibration, DoseResult, Profile, Tank } from './types';

export type Learned =
  | { ok: true; perSec: number; seconds: number; capped: boolean; from: number }
  | { ok: false; why: 'few' | 'unstable'; have: number };

const NEED = 3;
/** לומדת מההשקיות האחרונות כמה כל שנייה מעלה את הלחות, וממליצה על מנה מהסף לאמצע הטווח. */
export function learnDose(all: DoseResult[], c: Pick<Calibration, 'dry' | 'wet'>, p: Profile): Learned {
  const rates = all
    .filter((d) => d.actuator === 'tank' && d.seconds > 0)
    .map((d) => risePercent(d.rawBefore, d.rawAfter, c) / d.seconds)
    .filter((r) => r > 0.05)
    .slice(-8)
    .sort((a, b) => a - b);
  if (rates.length < NEED) return { ok: false, why: 'few', have: rates.length };
  const mid = Math.floor(rates.length / 2);
  const perSec = rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2;
  if ((rates[rates.length - 1] - rates[0]) / perSec > 0.8) return { ok: false, why: 'unstable', have: rates.length };
  const want = Math.round((p.maxMoisture - p.minMoisture) / 2 / perSec);
  return { ok: true, perSec, seconds: Math.min(MAX_DOSE_SEC, Math.max(1, want)), capped: want > MAX_DOSE_SEC, from: rates.length };
}

export type TankForecast =
  | { ok: true; days: number; mlLeft: number; mlPerDay: number; overLimit: boolean }
  | { ok: false; why: 'tank' | 'dose' | 'drying' };

export interface Demand { perSec: number | null; dryPerHour: number | null; hoursToFirst: number | null }
/** כמה ימים המים יספיקו לכל הצמחים על אותו מיכל. כל צמח מתחיל לצרוך כשהאדמה שלו מגיעה לסף. */
export function tankForecast(x: { tank: Tank | null; openSec: number; tankEmpty: boolean; plants: Demand[] }): TankForecast {
  const { tank } = x;
  if (!tank) return { ok: false, why: 'tank' };
  if (x.plants.some((p) => !p.perSec)) return { ok: false, why: 'dose' };
  if (x.plants.some((p) => !p.dryPerHour)) return { ok: false, why: 'drying' };
  const use = x.plants
    .map((p) => ({ from: (p.hoursToFirst ?? 0) / 24, sec: (p.dryPerHour! * 24) / p.perSec! }))
    .sort((a, b) => a.from - b.from);
  const mlLeft = x.tankEmpty ? 0 : Math.max(0, tank.ml - (x.openSec - tank.fillMark) * tank.mlPerSec);
  let left = mlLeft, rate = 0, day = 0;
  for (const u of use) {
    const need = rate * (u.from - day);
    if (rate > 0 && need >= left) break;
    left -= need; day = u.from; rate += u.sec * tank.mlPerSec;
  }
  return {
    ok: true, mlLeft, mlPerDay: use.reduce((a, u) => a + u.sec, 0) * tank.mlPerSec,
    days: day + left / rate, overLimit: use.some((u) => u.sec > DAILY_LIMIT_SEC),
  };
}

/** מרווח ביטחון של 20%, כי חום ורוח מייבשים מהר יותר מהרגיל. */
export function tripVerdict(f: Extract<TankForecast, { ok: true }>, days: number) {
  const missingMl = Math.max(0, Math.round((days - f.days) * f.mlPerDay));
  if (f.overLimit || f.days < days) return { level: 'short' as const, missingMl };
  return { level: f.days >= days * 1.2 ? ('ok' as const) : ('tight' as const), missingMl: 0 };
}
