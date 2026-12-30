import { beforeEach, describe, expect, it } from 'vitest';
import { SimStore } from '../src/sim/SimStore';
import { commandStatus, isOnline, validateProfile } from '../src/core/rules';
import { DAILY_LIMIT_SEC } from '../src/core/limits';

const T0 = new Date(2026, 11, 30, 10, 0, 0).getTime();
let now: number;
let s: SimStore;
const kit = (id = 'kit1') => s.getKits().find((k) => k.id === id)!;
const cmd = (id: string, k = 'kit1') => kit(k).commands.find((c) => c.id === id)!;
const advance = (sec: number) => { for (let i = 0; i < sec; i++) { now += 1000; s.tick(); } };

beforeEach(() => {
  now = T0;
  s = new SimStore(() => now);
  s.debug('kit1', { moisture: 45 });
  s.debug('kit2', { moisture: 45 });
  s.tick();
});

describe('פקודות השקיה', () => {
  it('פקודה תקינה עוברת pending, accepted, done', () => {
    const c = s.sendDose('kit1', 'tank');
    expect(cmd(c.id).status).toBe('pending');
    advance(1);
    expect(cmd(c.id).status).toBe('accepted');
    expect(kit().running?.actuator).toBe('tank');
    advance(c.durationSec + 1);
    expect(cmd(c.id).status).toBe('done');
    expect(kit().running).toBeNull();
    expect(kit().latest.moisture).toBeGreaterThan(45);
  });
  it('מיכל ריק: המשאבה נדחית עם סיבה', () => {
    s.debug('kit1', { tankEmpty: true });
    const c = s.sendDose('kit1', 'tank');
    advance(1);
    expect(cmd(c.id)).toMatchObject({ status: 'rejected', reason: 'tank_empty' });
    expect(kit().running).toBeNull();
  });
  it('מיכל ריק לא חוסם את הברז, שמחובר לרשת המים', () => {
    s.debug('kit1', { tankEmpty: true });
    const c = s.sendDose('kit1', 'mains');
    advance(1);
    expect(cmd(c.id).status).toBe('accepted');
  });
  it('המיכל מתרוקן באמצע מנה: המשאבה נעצרת מיד', () => {
    const c = s.sendDose('kit1', 'tank');
    advance(1);
    s.debug('kit1', { tankEmpty: true });
    advance(1);
    expect(kit().running).toBeNull();
    expect(cmd(c.id)).toMatchObject({ status: 'done', reason: 'tank_empty' });
  });
  it('פקודה ישנה מ-30 שניות לא מתבצעת כשהערכה חוזרת', () => {
    s.debug('kit1', { offline: true });
    const c = s.sendDose('kit1', 'tank');
    advance(31);
    expect(commandStatus(cmd(c.id), now)).toBe('expired');
    s.debug('kit1', { offline: false });
    advance(2);
    expect(cmd(c.id).status).toBe('expired');
    expect(kit().running).toBeNull();
    expect(kit().events.filter((e) => e.type === 'dose_done')).toHaveLength(0);
  });
  it('לחיצה כפולה יוצרת מנה אחת', () => {
    const a = s.sendDose('kit1', 'tank');
    const b = s.sendDose('kit1', 'tank');
    advance(1);
    const c = s.sendDose('kit1', 'tank');
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    advance(20);
    expect(kit().events.filter((e) => e.type === 'dose_done')).toHaveLength(1);
  });
  it('עצירה עוצרת מנה פעילה', () => {
    const c = s.sendDose('kit1', 'tank');
    advance(2);
    s.sendStop('kit1');
    advance(1);
    expect(kit().running).toBeNull();
    expect(cmd(c.id)).toMatchObject({ status: 'done', reason: 'stopped' });
  });
  it('עצירה לפני שהערכה קיבלה את הפקודה מונעת את המנה', () => {
    const c = s.sendDose('kit1', 'tank');
    s.sendStop('kit1');
    advance(3);
    expect(kit().running).toBeNull();
    expect(cmd(c.id)).toMatchObject({ status: 'done', reason: 'stopped' });
    expect(kit().latest.moisture).toBeLessThanOrEqual(45);
  });
  it('התקרה היומית חוסמת, ומתאפסת למחרת', () => {
    for (let i = 0; i < 40; i++) { s.debug('kit1', { moisture: 45, tankEmpty: false }); s.sendDose('kit1', 'tank'); advance(12); }
    const total = kit().events.reduce((n, e) => n + (e.seconds ?? 0), 0);
    expect(total).toBeLessThanOrEqual(DAILY_LIMIT_SEC);
    expect(kit().commands.at(-1)).toMatchObject({ status: 'rejected', reason: 'daily_limit' });
    now += 24 * 3600_000; s.debug('kit1', { moisture: 45 });
    const c = s.sendDose('kit1', 'tank');
    advance(1);
    expect(cmd(c.id).status).toBe('accepted');
  });
  it('קריאת חיישן בלתי אפשרית חוסמת השקיה', () => {
    s.debug('kit1', { moisture: -20 });
    const c = s.sendDose('kit1', 'tank');
    advance(1);
    expect(cmd(c.id)).toMatchObject({ status: 'rejected', reason: 'sensor_fault' });
  });
  it('ערכה בלי ברז דוחה פקודת ברז', () => {
    const c = s.sendDose('kit2', 'mains');
    advance(1);
    expect(cmd(c.id, 'kit2')).toMatchObject({ status: 'rejected', reason: 'no_mains' });
  });
});

describe('השקיה אוטומטית', () => {
  it('מתחילה מתחת לסף, וממתינה לספיגה לפני מנה נוספת', () => {
    s.debug('kit1', { moisture: 10 });
    advance(1);
    expect(kit().running?.auto).toBe(true);
    advance(60);
    expect(kit().events.filter((e) => e.type === 'dose_done')).toHaveLength(1);
  });
  it('ממשיכה בלי אינטרנט, והאירוע מגיע לענן בחיבור מחדש', () => {
    s.debug('kit1', { offline: true, moisture: 10 });
    advance(20);
    expect(kit().events).toHaveLength(0);
    s.debug('kit1', { offline: false });
    advance(1);
    expect(kit().events.some((e) => e.type === 'dose_done' && e.auto)).toBe(true);
  });
  it('מתריעה כשהלחות לא עולה אחרי השקיה', () => {
    s.debug('kit1', { moisture: 10, brokenHose: true });
    advance(11 * 60);
    expect(kit().events.some((e) => e.type === 'no_rise')).toBe(true);
  });
});

describe('חיבור ופרופיל', () => {
  it('ערכה ששותקת 2 דקות מוצגת כמנותקת', () => {
    s.debug('kit1', { offline: true });
    advance(119);
    expect(isOnline(kit(), now)).toBe(true);
    advance(3);
    expect(isOnline(kit(), now)).toBe(false);
    expect(isOnline(kit('kit2'), now)).toBe(true);
  });
  it('פרופיל לא הגיוני לא נשמר', () => {
    const before = kit().profile;
    expect(validateProfile({ minMoisture: 60, maxMoisture: 40, doseSec: 3 })).not.toBeNull();
    expect(validateProfile({ minMoisture: 30, maxMoisture: 50, doseSec: 99 })).not.toBeNull();
    expect(validateProfile({ minMoisture: NaN, maxMoisture: 50, doseSec: 3 })).not.toBeNull();
    expect(s.setProfile('kit1', { minMoisture: 60, maxMoisture: 40, doseSec: 3 })).not.toBeNull();
    expect(kit().profile).toEqual(before);
    expect(s.setProfile('kit1', { minMoisture: 25, maxMoisture: 55, doseSec: 3 })).toBeNull();
    expect(kit().profile.minMoisture).toBe(25);
  });
});
