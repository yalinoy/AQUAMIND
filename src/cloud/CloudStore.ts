import { toPercent } from '../core/calibration';
import { MEASURE_SEC } from '../core/limits';
import { commandStatus, isActive, validateProfile } from '../core/rules';
import type { Actuator, Calibration, Command, CommandStatus, Decision, DoseResult, HistoryPoint, KitEvent, KitStore, KitView, Plant, Profile, Reason, SensorId, Tank } from '../core/types';
import type { Db } from './db';

const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];
type Raw = Record<string, any>; // נתונים מהענן. כל שדה נבדק לפני שמשתמשים בו
interface Kit { id: string; board: string; slot: Slot; d: Raw; local: Command[] }
interface Board { id: string; d: Raw; kits: Kit[]; off: (() => void)[] }

const FACTORY: Calibration = { dry: 3150, wet: 1000, at: 0 }; // זהה ל-config.h
const PROFILE: Profile = { minMoisture: 30, maxMoisture: 60, doseSec: 5 };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = <V,>(v: unknown): (V & { id: string })[] => (v && typeof v === 'object' ? Object.entries(v).map(([id, x]) => ({ ...(x as V), id })) : []);
const DEAD_MS = 120_000;

/** הערכות האמיתיות. קורא מה שהבקר כתב ב-up, וכותב בקשות ב-down. */
export class CloudStore implements KitStore {
  private boards = new Map<string, Board>();
  private subs = new Set<() => void>();
  private views: KitView[] = [];
  private offRoot: () => void;
  private seq = 0;
  /** null עד שהרשימה נטענה. */
  boardIds: string[] | null = null;

  constructor(private db: Db, readonly uid: string, private clock: () => number = Date.now) {
    this.offRoot = db.watch(`users/${uid}/boards`, (v) => {
      this.boardIds = v && typeof v === 'object' ? Object.keys(v).sort() : [];
      for (const id of this.boards.keys()) if (!this.boardIds.includes(id)) this.drop(id);
      for (const id of this.boardIds) if (!this.boards.has(id)) this.open(id);
      this.refresh();
    });
  }

  close() { this.offRoot(); for (const id of [...this.boards.keys()]) this.drop(id); this.subs.clear(); }
  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  getKits = () => this.views;
  now = () => this.clock() + this.db.offset();

  private open(id: string) {
    const b: Board = { id, d: {}, kits: [], off: [] };
    this.boards.set(id, b);
    const on = (path: string, into: Raw, key: string, opts?: { last: number; by?: string }) =>
      b.off.push(this.db.watch(`boards/${id}/${path}`, (v) => { into[key] = v; this.refresh(); }, opts));
    for (const k of ['lastSeen', 'tankEmpty', 'sensors', 'ambient', 'mains']) on(`up/${k}`, b.d, k);
    on('app/tank', b.d, 'tank');
    for (const slot of SLOTS) {
      const kit: Kit = { id: `${id}_${slot}`, board: id, slot, d: {}, local: [] };
      b.kits.push(kit);
      for (const k of ['latest', 'state', 'results']) on(`up/${slot}/${k}`, kit.d, k);
      on(`up/${slot}/events`, kit.d, 'events', { last: 50, by: 'at' });
      on(`up/${slot}/doses`, kit.d, 'doses', { last: 20 });
      on(`up/${slot}/history`, kit.d, 'history', { last: 170 });
      for (const k of ['profile', 'calibration', 'commands']) on(`down/${slot}/${k}`, kit.d, k);
      on(`app/${slot}/plant`, kit.d, 'plant');
    }
  }
  private drop(id: string) { this.boards.get(id)?.off.forEach((f) => f()); this.boards.delete(id); }

  /** בקר שעוד לא שלח מדידה לא נותן צמחים. */
  private refresh() {
    let n = 0;
    this.views = [...this.boards.values()].flatMap((b) => { n++; const no = n; return b.kits.filter((k) => k.d.latest).map((k) => this.view(b, k, no)); });
    this.subs.forEach((f) => f());
  }

  private view(b: Board, k: Kit, no: number): KitView {
    const { latest, state, plant, profile: p, calibration: c } = k.d;
    const calibration: Calibration = num(c?.dry) !== null && num(c?.wet) !== null && c.dry !== c.wet ? { dry: c.dry, wet: c.wet, at: num(c.at) ?? 0 } : FACTORY;
    const saved: Profile = { minMoisture: p?.minMoisture, maxMoisture: p?.maxMoisture, doseSec: p?.doseSec };
    const profile = validateProfile(saved) ? PROFILE : saved;
    const pct = (raw: unknown) => { const r = num(raw); return r === null ? NaN : toPercent(r, calibration); };
    const sensors: SensorId[] = [];
    if (b.d.sensors?.light) sensors.push('light');
    if (b.d.sensors?.air) sensors.push('airTemp', 'airHumidity');
    const moisture = pct(latest?.raw);
    const run = state?.running;
    const now = this.now();
    const letter = k.slot === 'a' ? 'א׳' : 'ב׳';
    return {
      id: k.id, boardId: b.id, name: `ערכה ${no}, צמח ${letter}`, sensors, hasMains: k.slot === 'a' && b.d.mains === true,
      plant: { placement: 'indoor', kind: 'pothos', ...(plant ?? {}), name: plant?.name || `צמח ${letter}` } as Plant,
      lastSeen: num(b.d.lastSeen) ?? 0,
      latest: {
        at: num(latest?.at) ?? 0, raw: num(latest?.raw) ?? NaN, moisture, tankEmpty: b.d.tankEmpty === true, soilTemp: null,
        light: num(b.d.ambient?.light), airTemp: num(b.d.ambient?.airTemp), airHumidity: num(b.d.ambient?.airHumidity),
      },
      calibration, profile,
      pausedUntil: num(state?.pausedUntil),
      decision: { why: 'above_min', threshold: profile.minMoisture, ...(state?.decision ?? {}), moisture } as Decision,
      running: run ? { actuator: run.actuator === 'mains' ? 'mains' : 'tank', endsAt: num(run.endsAt) ?? now, auto: run.auto === true } : null,
      openSec: num(state?.openSec) ?? 0,
      tank: b.d.tank && num(b.d.tank.ml) !== null ? (b.d.tank as Tank) : null,
      doses: list<DoseResult>(k.d.doses).filter((x) => num(x.rawBefore) !== null && num(x.rawAfter) !== null).sort((x, y) => x.at - y.at),
      history: list<{ at: number; raw: number }>(k.d.history).map((h): HistoryPoint => ({ at: h.at, raw: h.raw, moisture: pct(h.raw) }))
        .filter((h) => h.moisture >= 0 && h.moisture <= 100 && now - h.at < 168 * 3600_000).sort((x, y) => x.at - y.at),
      events: list<Omit<KitEvent, 'id'>>(k.d.events).filter((e) => num(e.at) !== null).sort((x, y) => y.at - x.at),
      commands: k.local.map((x) => {
        const r = k.d.results?.[x.id] as { status: CommandStatus; reason?: Reason } | undefined;
        return r ? { ...x, status: r.status, reason: r.reason } : x;
      }),
    };
  }

  sendDose(kitId: string, actuator: Actuator, measure = false): Command {
    const v = this.views.find((k) => k.id === kitId)!;
    const active = v.commands.find((c) => c.action === 'dose' && isActive(c, this.now()));
    return active ?? this.push(kitId, 'dose', actuator, measure ? MEASURE_SEC : v.profile.doseSec, measure);
  }
  sendPause(kitId: string) { return this.push(kitId, 'pause', 'tank', 0); }
  sendResume(kitId: string) { return this.push(kitId, 'resume', 'tank', 0); }
  sendStop(kitId: string) { return this.push(kitId, 'stop', this.views.find((k) => k.id === kitId)?.running?.actuator ?? 'tank', 0); }
  setCalibration(kitId: string, c: Calibration) { this.put(kitId, `down/${this.kit(kitId).slot}/calibration`, c); }
  setTank(kitId: string, t: Tank) { this.put(kitId, 'app/tank', t); }
  setPlant(kitId: string, p: Plant) { this.put(kitId, `app/${this.kit(kitId).slot}/plant`, JSON.parse(JSON.stringify(p))); }
  setProfile(kitId: string, p: Profile) {
    const err = validateProfile(p);
    if (!err) this.put(kitId, `down/${this.kit(kitId).slot}/profile`, p);
    return err;
  }

  /** מוחק פקודות ותשובות שהסתיימו לפני שתי דקות, כדי שהבקר לא יקרא אותן שוב ושוב. */
  tidy() {
    const now = this.now(), del: Record<string, null> = {};
    for (const b of this.boards.values()) for (const k of b.kits) {
      const cmds = (k.d.commands ?? {}) as Record<string, Command>;
      for (const [id, c] of Object.entries(cmds)) if (now - (num(c.issuedAt) ?? 0) > DEAD_MS) del[`boards/${b.id}/down/${k.slot}/commands/${id}`] = null;
      for (const id of Object.keys(k.d.results ?? {})) {
        if (cmds[id]) continue;
        const mine = k.local.find((x) => x.id === id);
        if (mine) { const r = k.d.results[id]; k.local = k.local.map((x) => (x.id === id ? { ...x, status: r.status, reason: r.reason } : x)); }
        del[`boards/${b.id}/up/${k.slot}/results/${id}`] = null;
      }
    }
    if (Object.keys(del).length && this.db.connected()) this.db.update(del).catch(() => {});
  }

  private push(kitId: string, action: Command['action'], actuator: Actuator, durationSec: number, measure = false): Command {
    const k = this.kit(kitId);
    // השעה מוערכת לפי השרת ונקבעת עכשיו: פקודה שנתקעה בטלפון לא תשקה כשהחיבור יחזור
    const c: Command = { id: `${this.uid.slice(0, 6)}${this.now().toString(36)}${(++this.seq).toString(36)}`, action, actuator, durationSec, measure, issuedAt: Math.round(this.now()), status: 'pending' };
    const fail = () => {
      k.local = k.local.map((x) => (x.id === c.id && commandStatus(x, this.now()) === 'pending' ? { ...x, status: 'rejected', reason: 'no_connection' } : x));
      this.refresh();
    };
    k.local = [...k.local, c].slice(-30);
    if (!this.db.connected()) { fail(); return { ...c, status: 'rejected', reason: 'no_connection' }; }
    this.refresh();
    this.db.update({ [`boards/${k.board}/down/${k.slot}/commands/${c.id}`]: { action, actuator, durationSec, measure, issuedAt: c.issuedAt } }).catch(fail);
    return c;
  }
  private put(kitId: string, path: string, v: unknown) { this.db.update({ [`boards/${this.kit(kitId).board}/${path}`]: v }).catch(() => this.refresh()); }
  private kit(id: string): Kit {
    for (const b of this.boards.values()) for (const k of b.kits) if (k.id === id) return k;
    throw new Error(`אין ערכה ${id}`);
  }
}

export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** מצרף בקר לחשבון לפי הקוד שמודפס עליו. מחזיר שגיאה או null. */
export async function claimBoard(db: Db, uid: string, input: string): Promise<string | null> {
  const code = cleanCode(input);
  if (code.length !== 8) return 'בקוד יש 8 אותיות וספרות';
  if (!db.connected()) return 'אין חיבור לאינטרנט';
  try {
    const board = await db.get(`claims/${code}`);
    if (typeof board !== 'string') return 'לא מצאנו ערכה עם הקוד הזה';
    await db.update({ [`boards/${board}/members/${uid}`]: code });
    await db.update({ [`users/${uid}/boards/${board}`]: true });
    return null;
  } catch { return 'הצירוף נכשל. נסו שוב.'; }
}
