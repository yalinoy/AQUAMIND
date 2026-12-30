import { beforeEach, describe, expect, it } from 'vitest';
import { claimBoard, CloudStore } from '../src/cloud/CloudStore';
import { openAlerts } from '../src/core/alerts';
import { insight } from '../src/core/insight';
import { VirtualBoard } from '../src/sim/VirtualBoard';
import { Cloud } from './memoryDb';

const CODE = 'AB12CD34';
let cloud: Cloud, board: VirtualBoard, store: CloudStore, me: ReturnType<Cloud['client']>;
const step = async (ms = 1000) => { cloud.now += ms; await board.step(cloud.now); };
const run = async (sec: number) => { for (let i = 0; i < sec; i++) await step(); };
const kit = (i = 0) => store.getKits()[i];

beforeEach(async () => {
  cloud = new Cloud({ claims: { [CODE]: 'board1' }, boards: { board1: { device: 'dev1' }, board2: { device: 'dev2' } } });
  const dev = cloud.client('dev1');
  board = new VirtualBoard({
    getDown: () => dev.get('boards/board1/down'),
    patchUp: (v) => dev.update(Object.fromEntries(Object.entries(v).map(([k, x]) => [`boards/board1/up/${k}`, x]))),
  }, cloud.now);
  me = cloud.client('yali');
  store = new CloudStore(me, 'yali', () => cloud.now);
});

describe('צירוף ערכה', () => {
  it('קוד נכון מצרף, קוד שגוי לא', async () => {
    expect(store.boardIds).toEqual([]);
    expect(await claimBoard(me, 'yali', 'XXXXXXXX')).toContain('לא מצאנו');
    expect(await claimBoard(me, 'yali', 'ab')).toContain('8');
    expect(await claimBoard(me, 'yali', 'ab12-cd34')).toBeNull();
    expect(store.boardIds).toEqual(['board1']);
    expect(store.getKits()).toEqual([]); // הבקר עוד לא דיווח
    await step();
    expect(store.getKits().map((k) => k.id)).toEqual(['board1_a', 'board1_b']);
    expect(insight(kit(), cloud.now).kind).toBe('ok');
  });
});

describe('הרשאות', () => {
  it('זר לא קורא, לא משקה ולא מצרף את עצמו', async () => {
    const eve = cloud.client('eve');
    await expect(eve.get('boards/board1')).rejects.toThrow();
    await expect(eve.get('claims')).rejects.toThrow();
    await expect(eve.update({ 'boards/board1/members/eve': 'WRONG123' })).rejects.toThrow();
    await expect(eve.update({ 'boards/board1/down/a/commands/x': { action: 'dose', actuator: 'tank', durationSec: 5, issuedAt: cloud.now } })).rejects.toThrow();
    await expect(cloud.client(null).get(`claims/${CODE}`)).rejects.toThrow();
  });
  it('קוד של בקר אחד לא פותח בקר אחר, ובקר לא כותב לבקר אחר', async () => {
    await expect(me.update({ 'boards/board2/members/yali': CODE })).rejects.toThrow();
    await expect(cloud.client('dev1').update({ 'boards/board2/up/tankEmpty': true })).rejects.toThrow();
  });
  it('המסד דוחה פקודה ישנה, מנה ארוכה וסף מסוכן, גם מחשבון מורשה', async () => {
    await claimBoard(me, 'yali', CODE);
    const cmd = (x: object) => me.update({ 'boards/board1/down/a/commands/x': { action: 'dose', actuator: 'tank', durationSec: 5, issuedAt: cloud.now, ...x } });
    await expect(cmd({ issuedAt: cloud.now - 90_000 })).rejects.toThrow();
    await expect(cmd({ issuedAt: cloud.now + 60_000 })).rejects.toThrow();
    await expect(cmd({ durationSec: 60 })).rejects.toThrow();
    await expect(me.update({ 'boards/board1/down/a/profile': { minMoisture: 90, maxMoisture: 95, doseSec: 30 } })).rejects.toThrow();
    await expect(me.update({ 'boards/board1/up/a/latest': { raw: 1 } })).rejects.toThrow();
    await cmd({});
  });
});

describe('מקצה לקצה מול בקר מדומה', () => {
  beforeEach(async () => { await claimBoard(me, 'yali', CODE); await step(); });

  it('השקיה מהטלפון עוברת אישור, השקיה וסיום', async () => {
    store.sendDose('board1_a', 'tank');
    expect(kit().commands.at(-1)!.status).toBe('pending');
    await step();
    expect(kit().commands.at(-1)!.status).toBe('accepted');
    expect(kit().running?.auto).toBe(false);
    await run(6);
    expect(kit().commands.at(-1)!.status).toBe('done');
    expect(kit().running).toBeNull();
    expect(kit().events[0].type).toBe('dose_done');
    expect(kit().openSec).toBeCloseTo(5, 0);
  });
  it('לחיצה כפולה היא מנה אחת, ועצירה עוצרת', async () => {
    expect(store.sendDose('board1_a', 'tank').id).toBe(store.sendDose('board1_a', 'tank').id);
    await run(2);
    store.sendStop('board1_a');
    await step();
    expect(kit().running).toBeNull();
    expect(kit().events[0].type).toBe('dose_stopped');
  });
  it('בלי אינטרנט הפקודה נכשלת מיד ולא נשלחת אחר כך', async () => {
    me.online = false;
    expect(store.sendDose('board1_a', 'tank').reason).toBe('no_connection');
    me.online = true;
    await run(3);
    expect(kit().running).toBeNull();
    expect(cloud.value('boards/board1/down/a/commands')).toBeNull();
  });
  it('כיול, פרופיל, צמח ומיכל נשמרים בענן ומגיעים לבקר', async () => {
    store.setCalibration('board1_a', { dry: 3100, wet: 1300, at: cloud.now });
    expect(store.setProfile('board1_a', { minMoisture: 40, maxMoisture: 70, doseSec: 6 })).toBeNull();
    store.setPlant('board1_a', { name: 'שרך', kind: 'pothos', placement: 'indoor', group: 'moist', species: undefined });
    store.setTank('board1_b', { ml: 900, mlPerSec: 20, fillMark: 0 });
    await step();
    expect(board.kits[0].profile.minMoisture).toBe(40);
    expect(kit().latest.moisture).toBeCloseTo(45, 0);
    expect(kit().plant.name).toBe('שרך');
    expect(kit(0).tank).toEqual(kit(1).tank);
  });
  it('השהיה לכיול עוצרת את ההשקיה וחוזרת', async () => {
    store.sendPause('board1_a');
    await step();
    expect(kit().pausedUntil).toBeGreaterThan(cloud.now);
    store.sendResume('board1_a');
    await step();
    expect(kit().pausedUntil).toBeNull();
  });
  it('פקודות ותשובות ישנות נמחקות, והמשתמש עדיין רואה את התוצאה', async () => {
    store.sendDose('board1_a', 'tank');
    await run(7);
    await step(130_000);
    store.tidy(); await Promise.resolve(); store.tidy(); await Promise.resolve();
    expect(cloud.value('boards/board1/down/a/commands')).toBeNull();
    expect(cloud.value('boards/board1/up/a/results')).toBeNull();
    expect(kit().commands.at(-1)!.status).toBe('done');
    await run(3);
    expect(kit().running).toBeNull();
  });
  it('מיכל ריק פותח התראה אחת לבקר, והיא נסגרת לבד', async () => {
    board.water.waterMl = 0;
    await step();
    const open = openAlerts(store.getKits(), cloud.now);
    expect(open.map((a) => a.kind)).toEqual(['tank_empty']);
    expect(open[0].plants).toHaveLength(2);
    board.water.waterMl = 1000;
    await step();
    expect(openAlerts(store.getKits(), cloud.now)).toEqual([]);
  });
  it('בקר ששתק שתי דקות פותח התראה', () => {
    cloud.now += 121_000;
    expect(openAlerts(store.getKits(), cloud.now).map((a) => a.kind)).toEqual(['offline']);
  });
  it('נתונים חסרים או משובשים לא מפילים את האפליקציה', async () => {
    const dev = cloud.client('dev1');
    await dev.update({ 'boards/board1/up/a/latest': { at: 'x' }, 'boards/board1/up/a/events/z': { type: 'dose_done' }, 'boards/board1/up/a/state': null, 'boards/board1/up/sensors': null });
    expect(kit().latest.moisture).toBeNaN();
    expect(insight(kit(), cloud.now).kind).toBe('fault');
  });
});
