import { COMMAND_TTL_MS, MAX_DOSE_SEC, OFFLINE_AFTER_MS } from './limits';
import type { Command, CommandStatus, KitView, Profile } from './types';

export const isOnline = (k: KitView, now: number) => now - k.lastSeen <= OFFLINE_AFTER_MS;

/** פקודה שאף ערכה לא ענתה עליה בזמן פגה, גם אם בענן עדיין כתוב pending. */
export const commandStatus = (c: Command, now: number): CommandStatus =>
  c.status === 'pending' && now - c.issuedAt > COMMAND_TTL_MS ? 'expired' : c.status;

export const isActive = (c: Command, now: number) => {
  const st = commandStatus(c, now);
  return st === 'pending' || st === 'accepted';
};

export const validMoisture = (m: number) => Number.isFinite(m) && m >= 0 && m <= 100;

export function validateProfile(p: Profile): string | null {
  if (![p.minMoisture, p.maxMoisture, p.doseSec].every(Number.isFinite)) return 'חסר ערך';
  if (p.minMoisture < 5 || p.maxMoisture > 95) return 'הסף צריך להיות בין 5% ל-95%';
  if (p.maxMoisture - p.minMoisture < 5) return 'צריך פער של 5% לפחות בין הספים';
  if (p.doseSec < 1 || p.doseSec > MAX_DOSE_SEC) return `מנה היא בין 1 ל-${MAX_DOSE_SEC} שניות`;
  return null;
}

export type Level = 'dry' | 'ok' | 'wet' | 'fault';
export const level = (k: KitView): Level => {
  const m = k.latest.moisture;
  if (!validMoisture(m)) return 'fault';
  return m < k.profile.minMoisture ? 'dry' : m > k.profile.maxMoisture ? 'wet' : 'ok';
};
