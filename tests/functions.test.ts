import { describe, expect, it, vi } from 'vitest';
import { messageFor, offlineAction, sendPush } from '../functions/alerts.js';
import { DAILY_IDS, GROUP_IDS as SERVER_GROUPS, identify } from '../functions/identify.js';
import { GROUP_IDS, GROUPS, parseIdentification } from '../src/core/groups';

const image = 'A'.repeat(200);
const reply = (o: unknown, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, text: async () => 'x', json: async () => ({ candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }] }) }));
const ask = (o: unknown, more = {}) => identify({ uid: 'u', image, use: async () => 1, key: 'k', model: 'm', fetch: reply(o), ...more });
const basil = { found: true, name: 'בזיליקום', species: 'Ocimum basilicum', group: 'herb', confidence: 'high' };

describe('זיהוי צמח', () => {
  it('אותן קבוצות בשרת ובאפליקציה', () => expect(SERVER_GROUPS).toEqual(GROUP_IDS));
  it('תשובה תקינה עוברת עד הפרופיל', async () => {
    const r = parseIdentification(await ask(basil))!;
    expect(r).toEqual(basil);
    expect(GROUPS[r.group!].profile.minMoisture).toBe(35);
  });
  it('תשובה משובשת, קבוצה מומצאת או שדות נוספים לא נכנסים', async () => {
    await expect(ask('לא JSON')).rejects.toThrow();
    await expect(ask({ ...basil, group: 'swamp' })).rejects.toThrow();
    expect(await ask({ ...basil, minMoisture: 95, doseSec: 999 })).not.toHaveProperty('doseSec');
    for (const bad of [null, 'x', {}, { found: true }, { ...basil, name: '' }, { ...basil, group: 'x' }]) expect(parseIdentification(bad)).toBeNull();
    expect(parseIdentification({ found: false })!.found).toBe(false);
  });
  it('דורש התחברות, תמונה תקינה ומכסה יומית, ולא קורא ל-AI בלעדיהם', async () => {
    const fetch = reply(basil);
    await expect(ask(basil, { uid: undefined, fetch })).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(ask(basil, { image: '<script>'.repeat(50), fetch })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(ask(basil, { use: async () => DAILY_IDS + 1, fetch })).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('תקלה בשירות מוחזרת כשגיאה ברורה', () => expect(ask(basil, { fetch: reply('', false) })).rejects.toMatchObject({ code: 'unavailable' }));
});

describe('Push', () => {
  const now = 1e12;
  it('שולח רק על תקלות, ולא על אירוע ישן', () => {
    expect(messageFor({ type: 'tank_empty', at: now }, 'a', 'ב', now)!.key).toBe('tank_empty');
    expect(messageFor({ type: 'tank_empty', at: now }, 'b', 'ב', now)!.key).toBe('tank_empty');
    expect(messageFor({ type: 'no_rise', at: now }, 'a', 'בזיליקום', now)!.title).toContain('בזיליקום');
    expect(messageFor({ type: 'dose_done', at: now }, 'a', 'x', now)).toBeNull();
    expect(messageFor({ type: 'tank_empty', at: now - 2 * 3600_000 }, 'a', 'x', now)).toBeNull();
    expect(messageFor(null, 'a', 'x', now)).toBeNull();
  });
  it('ניתוק מתריע פעם אחת, ומתאפס כשהבקר חוזר', () => {
    expect(offlineAction(now - 11 * 60_000, false, now)).toBe('alert');
    expect(offlineAction(now - 11 * 60_000, true, now)).toBeNull();
    expect(offlineAction(now, true, now)).toBe('clear');
    expect(offlineAction(null, false, now)).toBeNull();
  });
  it('מחזיר טלפונים שהסירו את האפליקציה', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ data: [{ status: 'ok' }, { status: 'error', message: '', details: { error: 'DeviceNotRegistered' } }] }) }));
    expect(await sendPush(['t1', 't2'], { title: 'x' }, fetch)).toEqual(['t2']);
  });
});
