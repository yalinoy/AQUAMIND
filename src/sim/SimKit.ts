import { toPercent } from '../core/calibration';
import { COMMAND_TTL_MS, DAILY_LIMIT_SEC, MAX_DOSE_SEC, MAX_NO_RISE, MIN_RISE, PAUSE_MS, SOAK_MS } from '../core/limits';
import { validMoisture } from '../core/rules';
import type { Actuator, Calibration, Command, CommandStatus, Decision, DoseResult, KitEvent, Profile, Reading, Reason, SensorId } from '../core/types';

export interface KitConfig {
  id: string; boardId: string; name: string; hasMains: boolean; sensors: SensorId[]; moisture: number; profile: Profile;
  sensor: { dry: number; wet: number }; // איך החיישן הזה באמת מתנהג
  factory: { dry: number; wet: number }; // מה שהבקר מניח לפני כיול
  gain: number; // כמה אחוזים כל שנייה של השקיה מוסיפה בעציץ הזה
}
interface Running { actuator: Actuator; startedAt: number; endsAt: number; commandId?: string; measure: boolean; moisture: number }

export const DRY_PER_SEC = 0.25 / 3600; // רבע אחוז בשעה
const TANK_ML = 1000, FLOW_ML_SEC = 20;
/** מה שמשותף לשני הצמחים על אותו בקר: מיכל אחד, וברז אחד פתוח בכל רגע. */
export class SimBoard { waterMl = TANK_ML; open: SimKit | null = null }
const dayKey = (t: number) => new Date(t).toDateString();
const daylight = (t: number) => {
  const d = new Date(t);
  return Math.max(0, Math.sin(((d.getHours() + d.getMinutes() / 60 - 6.5) / 10.5) * Math.PI));
};
export const toRaw = (m: number, s: { dry: number; wet: number }) => s.dry + ((s.wet - s.dry) * m) / 100;

/** מה שירוץ על ה-ESP32. הלוגיקה כאן היא המפרט לקוד הבקר: כל ההגנות מקומיות. */
export class SimKit {
  moisture: number; // הלחות האמיתית. הבקר מכיר רק את measured
  probe: 'soil' | 'air' | 'wet' = 'soil';
  brokenHose = false;
  offline = false;
  running: Running | null = null;
  profile: Profile;
  calibration: Calibration;
  events: KitEvent[] = [];
  doses: DoseResult[];
  openSec = 0;
  pausedUntil: number | null = null;
  decision: Decision;
  /** תשובות לפקודות. נשמרות מקומית עד שיש חיבור. */
  outcomes = new Map<string, { status: CommandStatus; reason?: Reason }>();
  private usedSec = 0;
  private usedDay = '';
  private lastTick: number;
  private soak: { until: number; learn: Omit<DoseResult, 'at' | 'rawAfter'> | null } | null = null;
  private wasEmpty = false;
  private noRise = 0;
  private held: string | null = null;
  private checkedDay: string;
  private seq = 0;

  constructor(readonly cfg: KitConfig, now: number, readonly board = new SimBoard()) {
    this.moisture = cfg.moisture;
    this.profile = cfg.profile;
    this.calibration = { ...cfg.factory, at: 0 };
    this.lastTick = now;
    this.checkedDay = dayKey(now);
    this.decision = { why: 'above_min', moisture: this.measured(), threshold: cfg.profile.minMoisture };
    const base = cfg.profile.minMoisture;
    this.doses = [0.95, 1.04, 1, 0.98].map((k, i) => ({
      at: now - (8 - i * 2) * 86_400_000, actuator: 'tank', seconds: cfg.profile.doseSec,
      rawBefore: toRaw(base, cfg.sensor), rawAfter: toRaw(base + cfg.gain * k * cfg.profile.doseSec, cfg.sensor),
    }));
  }

  get tankEmpty() { return this.board.waterMl <= 0; }
  set tankEmpty(v: boolean) { this.board.waterMl = v ? 0 : TANK_ML; }
  raw() { return this.probe === 'air' ? this.cfg.sensor.dry : this.probe === 'wet' ? this.cfg.sensor.wet : toRaw(this.moisture, this.cfg.sensor); }
  measured() { return toPercent(this.raw(), this.calibration); }

  tick(now: number, inbox: Command[]) {
    this.physics(now);
    if (dayKey(now) !== this.usedDay) { this.usedDay = dayKey(now); this.usedSec = 0; }
    if (this.pausedUntil && now >= this.pausedUntil) this.pausedUntil = null;

    // ההגנות קודמות לכול
    if (this.tankEmpty && !this.wasEmpty) this.log(now, { type: 'tank_empty' });
    this.wasEmpty = this.tankEmpty;
    if (this.running?.actuator === 'tank' && this.tankEmpty) this.finish(now, 'tank_empty');
    else if (this.running && now >= this.running.endsAt) this.finish(now);

    // עצירה והשהיה לפני מנות, כדי שפקודות שהגיעו יחד לא יפתחו ברז
    const fresh = inbox.filter((c) => !this.outcomes.has(c.id));
    for (const c of fresh) if (c.action === 'stop') this.stop(c, fresh, now);
    for (const c of fresh) if (c.action === 'pause' || c.action === 'resume') this.pause(c, now);
    for (const c of fresh) if (c.action === 'dose' && !this.outcomes.has(c.id)) this.handleDose(c, now);

    this.settle(now);
    this.auto(now);
    this.dailyCheck(now);
    this.lastTick = now;
  }

  reading(now: number): Reading {
    const wave = Math.sin(now / 900_000);
    const has = (s: SensorId) => this.cfg.sensors.includes(s);
    return {
      at: now, raw: this.raw(), moisture: this.measured(), tankEmpty: this.tankEmpty,
      soilTemp: has('soilTemp') ? 19.5 + wave : null, airTemp: has('airTemp') ? 22 + 1.5 * wave : null,
      airHumidity: has('airHumidity') ? 52 - 4 * wave : null, light: has('light') ? Math.round(daylight(now) * 9000) : null,
    };
  }

  private physics(now: number) {
    const dt = Math.max(0, (now - this.lastTick) / 1000);
    const wetSec = this.running ? Math.max(0, Math.min(now, this.running.endsAt) - Math.max(this.lastTick, this.running.startedAt)) / 1000 : 0;
    if (this.running?.actuator === 'tank') { this.openSec += wetSec; this.board.waterMl -= wetSec * FLOW_ML_SEC; }
    if (!validMoisture(this.moisture)) return;
    this.moisture = Math.max(0, this.moisture - dt * DRY_PER_SEC);
    if (wetSec && !this.brokenHose && !this.running!.measure) this.moisture = Math.min(100, this.moisture + wetSec * this.cfg.gain);
  }

  /** null אם מותר להשקות, אחרת הסיבה. */
  private blocked(actuator: Actuator, sec: number, measure = false): Exclude<Reason, 'no_connection'> | null {
    if (actuator === 'mains' && !this.cfg.hasMains) return 'no_mains';
    if (!Number.isFinite(sec) || sec <= 0 || sec > MAX_DOSE_SEC) return 'bad_duration';
    if (this.board.open) return 'busy'; // גם כשהצמח השני על אותו בקר משקה
    if (this.pausedUntil) return 'paused';
    if (!measure && !validMoisture(this.measured())) return 'sensor_fault';
    if (actuator === 'tank' && this.tankEmpty) return 'tank_empty';
    if (this.usedSec + sec > DAILY_LIMIT_SEC) return 'daily_limit';
    return null;
  }

  private handleDose(c: Command, now: number) {
    if (now - c.issuedAt > COMMAND_TTL_MS) {
      this.outcomes.set(c.id, { status: 'expired', reason: 'too_old' });
      return;
    }
    const reason = this.blocked(c.actuator, c.durationSec, c.measure);
    if (reason) {
      this.outcomes.set(c.id, { status: 'rejected', reason });
      this.log(now, { type: 'rejected', actuator: c.actuator, reason });
      return;
    }
    this.start(c.actuator, c.durationSec, now, c.id, !!c.measure);
    this.outcomes.set(c.id, { status: 'accepted' });
  }

  private stop(c: Command, inbox: Command[], now: number) {
    if (this.running && now - c.issuedAt <= COMMAND_TTL_MS) this.finish(now, 'stopped');
    for (const d of inbox) {
      if (d.action === 'dose' && d.issuedAt <= c.issuedAt) this.outcomes.set(d.id, { status: 'done', reason: 'stopped' });
    }
    this.outcomes.set(c.id, { status: 'done' });
  }

  private pause(c: Command, now: number) {
    if (now - c.issuedAt > COMMAND_TTL_MS) { this.outcomes.set(c.id, { status: 'expired', reason: 'too_old' }); return; }
    if (c.action === 'pause') {
      if (this.running) this.finish(now, 'stopped');
      this.pausedUntil = now + PAUSE_MS;
    } else this.pausedUntil = null;
    this.outcomes.set(c.id, { status: 'done' });
  }

  /** אחרי הספיגה: לומדים מהמנה, או מזהים שהמים לא הגיעו. */
  private settle(now: number) {
    if (!this.soak || now < this.soak.until) return;
    const { learn } = this.soak;
    this.soak = null;
    if (!learn || this.pausedUntil || !validMoisture(this.measured())) return;
    if (this.measured() - toPercent(learn.rawBefore, this.calibration) < MIN_RISE) { this.noRise++; this.log(now, { type: 'no_rise' }); return; }
    this.noRise = 0;
    this.doses = [...this.doses, { ...learn, at: now, rawAfter: this.raw() }].slice(-20);
  }

  private auto(now: number) {
    const moisture = this.measured(), threshold = this.profile.minMoisture;
    const set = (why: Decision['why']) => { this.decision = { why, moisture, threshold }; };
    if (this.running) return set('watering');
    if (this.pausedUntil) return set('paused');
    if (this.soak) return set('soaking');
    if (validMoisture(moisture) && moisture >= threshold) { this.held = null; return set('above_min'); }
    const why = this.noRise >= MAX_NO_RISE ? 'no_rise' : this.blocked('tank', this.profile.doseSec);
    if (why) {
      if (why !== 'busy' && this.held !== why) this.log(now, { type: 'held', reason: why, moisture, threshold });
      if (why !== 'busy') this.held = why;
      return set(why);
    }
    this.held = null;
    this.start('tank', this.profile.doseSec, now);
    set('watering');
  }

  /** שורה אחת בבוקר, כדי שגם יום בלי השקיה יקבל הסבר. */
  private dailyCheck(now: number) {
    if (dayKey(now) === this.checkedDay || new Date(now).getHours() < 8) return;
    this.checkedDay = dayKey(now);
    this.log(now, { type: 'check', moisture: this.decision.moisture, threshold: this.decision.threshold });
  }

  private start(actuator: Actuator, sec: number, now: number, commandId?: string, measure = false) {
    this.running = { actuator, startedAt: now, endsAt: now + sec * 1000, commandId, measure, moisture: this.measured() };
    this.board.open = this;
    // לומדים רק ממנה נקייה: לתוך העציץ, ולא בזמן שמנה קודמת עוד נספגת
    const clean = !measure && !this.soak;
    if (!measure) this.soak = { until: now + sec * 1000 + SOAK_MS, learn: clean ? { actuator, seconds: sec, rawBefore: this.raw() } : null };
  }

  private finish(now: number, reason?: Reason) {
    const r = this.running!;
    const seconds = Math.round((Math.min(now, r.endsAt) - r.startedAt) / 1000);
    this.usedSec += seconds;
    this.running = null;
    this.board.open = null;
    if (reason && this.soak) this.soak.learn = null;
    if (r.commandId) this.outcomes.set(r.commandId, { status: 'done', reason });
    this.log(now, { type: reason ? 'dose_stopped' : 'dose_done', actuator: r.actuator, auto: !r.commandId, seconds, reason, moisture: r.moisture, threshold: this.profile.minMoisture });
  }

  private log(at: number, e: Omit<KitEvent, 'id' | 'at'>) {
    this.events = [{ ...e, at, id: `${this.cfg.id}-${++this.seq}` }, ...this.events].slice(0, 50);
  }
}
