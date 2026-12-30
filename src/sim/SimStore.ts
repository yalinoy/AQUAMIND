import { isActive, validateProfile } from '../core/rules';
import { MEASURE_SEC } from '../core/limits';
import { toPercent } from '../core/calibration';
import type { Actuator, Calibration, Command, HistoryPoint, KitStore, KitView, Plant, Profile, Tank } from '../core/types';
import { DRY_PER_SEC, SimBoard, SimKit, toRaw, type KitConfig } from './SimKit';

// לפי הציוד שהגיע: 4 חיישני לחות התנגדותיים (מיליוולט, יורד עם הלחות), 4 ברזי 4.5V, 2 מצופים ו-2 חיישני אור.
export const FACTORY = { dry: 3150, wet: 1000 }; // זהה ל-config.h בקוד הבקר
const KITS: (KitConfig & { plant: Plant })[] = [
  { id: 'kit1', boardId: 'board1', name: 'ערכה 1, ברז א׳', plant: { name: 'בזיליקום', kind: 'basil', placement: 'indoor' }, hasMains: true, sensors: ['light'],
    moisture: 41, profile: { minMoisture: 30, maxMoisture: 60, doseSec: 5 }, gain: 1.6, sensor: FACTORY, factory: FACTORY },
  { id: 'kit2', boardId: 'board1', name: 'ערכה 1, ברז ב׳', plant: { name: 'מונסטרה', kind: 'monstera', placement: 'indoor' }, hasMains: false, sensors: ['light'],
    moisture: 28, profile: { minMoisture: 20, maxMoisture: 45, doseSec: 4 }, gain: 2.4, sensor: { dry: 3100, wet: 1500 }, factory: FACTORY },
  { id: 'kit3', boardId: 'board2', name: 'ערכה 2, ברז א׳', plant: { name: 'פוטוס', kind: 'pothos', placement: 'indoor' }, hasMains: false, sensors: ['light'],
    moisture: 44, profile: { minMoisture: 25, maxMoisture: 55, doseSec: 5 }, gain: 2, sensor: { dry: 3080, wet: 1250 }, factory: FACTORY },
  { id: 'kit4', boardId: 'board2', name: 'ערכה 2, ברז ב׳', plant: { name: 'אלוורה', kind: 'aloe', placement: 'indoor' }, hasMains: false, sensors: ['light'],
    moisture: 24, profile: { minMoisture: 10, maxMoisture: 35, doseSec: 3 }, gain: 2.2, sensor: { dry: 3120, wet: 1400 }, factory: FACTORY },
];
export type Fault = Partial<Pick<SimKit, 'moisture' | 'tankEmpty' | 'brokenHose' | 'offline' | 'probe'>>;

const HOUR = 3600_000;
/** שבוע לאחור: ירידה קבועה, והשקיה בכל פעם שמגיעים לסף. */
function seedHistory(k: KitConfig, now: number): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  let m = k.moisture;
  for (let h = 0; h <= 168; h++) {
    const raw = toRaw(m, k.sensor);
    out.push({ at: now - h * HOUR, raw, moisture: toPercent(raw, k.factory) });
    m += DRY_PER_SEC * 3600;
    if (m > k.profile.maxMoisture - 6) m = k.profile.minMoisture;
  }
  return out.reverse();
}

/** שתי ערכות מדומות ו"ענן" ביניהן לבין האפליקציה. ערכה מנותקת לא קוראת ולא כותבת לענן. */
export class SimStore implements KitStore {
  private kits: SimKit[];
  private cloud: KitView[];
  private subs = new Set<() => void>();
  private seq = 0;

  constructor(private clock: () => number = Date.now) {
    const now = clock();
    const boards = new Map(KITS.map((c) => [c.boardId, new SimBoard()]));
    this.kits = KITS.map((c) => new SimKit(c, now, boards.get(c.boardId)));
    this.cloud = this.kits.map((k, i) => ({
      plant: KITS[i].plant, history: seedHistory(k.cfg, now),
      id: k.cfg.id, boardId: k.cfg.boardId, sensors: k.cfg.sensors, name: k.cfg.name, hasMains: k.cfg.hasMains, lastSeen: now,
      latest: k.reading(now), profile: k.profile, running: null, commands: [], events: [],
      calibration: k.calibration, pausedUntil: null, decision: k.decision, doses: k.doses, openSec: 0, tank: null,
    }));
  }

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  getKits = () => this.cloud;

  private offset = 0;
  now = () => this.clock() + this.offset;

  /** רק בסימולטור: מריץ קדימה את הזמן, כדי לראות ספיגה וימים של ייבוש. */
  skip(ms: number) {
    const end = this.offset + ms;
    while (this.offset < end) {
      this.offset = Math.min(end, this.offset + (this.kits.some((k) => k.running) ? 1000 : 30_000));
      this.step();
    }
    this.emit();
  }

  tick() { this.step(); this.emit(); }

  private step() {
    const now = this.now();
    this.cloud = this.cloud.map((view, i) => {
      const k = this.kits[i];
      if (k.offline) { k.tick(now, []); return view; }
      k.profile = view.profile;
      k.calibration = view.calibration;
      k.tick(now, view.commands.filter((c) => c.status === 'pending'));
      return {
        ...view,
        lastSeen: now,
        latest: k.reading(now),
        history: this.addPoint(view.history, now, k.raw(), k.measured(), k.probe === 'soil'),
        running: k.running && { actuator: k.running.actuator, endsAt: k.running.endsAt, auto: !k.running.commandId },
        commands: view.commands.map((c) => ({ ...c, ...k.outcomes.get(c.id) })),
        events: k.events,
        pausedUntil: k.pausedUntil, decision: k.decision, doses: k.doses, openSec: k.openSec,
      };
    });
  }

  sendDose(kitId: string, actuator: Actuator, measure = false): Command {
    const view = this.view(kitId);
    const active = view.commands.find((c) => c.action === 'dose' && isActive(c, this.now()));
    return active ?? this.push(kitId, 'dose', actuator, measure ? MEASURE_SEC : view.profile.doseSec, measure);
  }
  sendPause(kitId: string) { return this.push(kitId, 'pause', 'tank', 0); }
  sendResume(kitId: string) { return this.push(kitId, 'resume', 'tank', 0); }
  /** כיול חדש מתקן גם את מה שכבר נמדד, כי הכול שמור גולמי. */
  setCalibration(kitId: string, calibration: Calibration) {
    this.patch(kitId, (v) => ({
      ...v, calibration,
      history: v.history.map((h) => ({ ...h, moisture: toPercent(h.raw, calibration) })),
      latest: { ...v.latest, moisture: toPercent(v.latest.raw, calibration) },
    }));
  }
/** המיכל שייך לבקר, ולכן נשמר לכל הצמחים שעליו. */
  setTank(kitId: string, tank: Tank) {
    const { boardId } = this.view(kitId);
    this.cloud = this.cloud.map((v) => (v.boardId === boardId ? { ...v, tank } : v));
    this.emit();
  }
  sendStop(kitId: string): Command {
    return this.push(kitId, 'stop', this.view(kitId).running?.actuator ?? 'tank', 0);
  }
  setPlant(kitId: string, plant: Plant) { this.patch(kitId, (v) => ({ ...v, plant })); }
  setProfile(kitId: string, profile: Profile) {
    const err = validateProfile(profile);
    if (!err) this.patch(kitId, (v) => ({ ...v, profile }));
    return err;
  }

  private addPoint(h: HistoryPoint[], now: number, raw: number, moisture: number, inSoil: boolean) {
    if (now - (h.at(-1)?.at ?? 0) < HOUR || !inSoil || !(moisture >= 0 && moisture <= 100)) return h;
    return [...h, { at: now, raw, moisture }].filter((p) => now - p.at <= 168 * HOUR);
  }

  /** רק בסימולטור: יצירת תקלות לבדיקה ולהדגמה. */
  debug(kitId: string, f: Fault) { Object.assign(this.sim(kitId), f); }
  faults(kitId: string) { const { tankEmpty, brokenHose, offline } = this.sim(kitId); return { tankEmpty, brokenHose, offline }; }

  private push(kitId: string, action: Command['action'], actuator: Actuator, durationSec: number, measure = false) {
    const c: Command = { id: `c${++this.seq}`, action, actuator, durationSec, measure, issuedAt: this.now(), status: 'pending' };
    this.patch(kitId, (v) => ({ ...v, commands: [...v.commands, c].slice(-50) }));
    return c;
  }
  private patch(kitId: string, f: (v: KitView) => KitView) {
    this.cloud = this.cloud.map((v) => (v.id === kitId ? f(v) : v));
    this.emit();
  }
  private view(id: string) { const v = this.cloud.find((k) => k.id === id); if (!v) throw new Error(`אין ערכה ${id}`); return v; }
  private sim(id: string) { const k = this.kits.find((x) => x.cfg.id === id); if (!k) throw new Error(`אין ערכה ${id}`); return k; }
  private emit() { this.subs.forEach((f) => f()); }
}
