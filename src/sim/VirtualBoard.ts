import type { Command, Profile } from '../core/types';
import { validateProfile } from '../core/rules';
import { SimBoard, SimKit, type KitConfig } from './SimKit';

/** מה שלבקר יש מול הענן: קורא את down, מעדכן את up. */
export interface DeviceIo { getDown(): Promise<any>; patchUp(v: Record<string, unknown>): Promise<void> }
const FACTORY = { dry: 3150, wet: 1000 };
const SLOTS = ['a', 'b'];

/** בקר מדומה שמדבר עם Firebase באותו מבנה של firmware/src/main.cpp. מאפשר לבדוק את הענן לפני שהחומרה מוכנה. */
export class VirtualBoard {
  readonly water = new SimBoard();
  readonly kits: SimKit[];
  private sentEvents = new Set<string>();
  private historyAt = 0;
  private reported = [new Set<string>(), new Set<string>()];
  constructor(private io: DeviceIo, now: number, private boot = now.toString(36)) {
    const cfg = (i: number): KitConfig => ({
      id: SLOTS[i], boardId: 'b', name: '', hasMains: false, sensors: ['light'], moisture: i ? 34 : 45,
      profile: { minMoisture: 30, maxMoisture: 60, doseSec: 5 }, gain: 2, sensor: { dry: 3100, wet: 1300 }, factory: FACTORY,
    });
    this.kits = [0, 1].map((i) => new SimKit(cfg(i), now, this.water));
    this.kits.forEach((k) => { k.doses = []; });
  }

  /** סיבוב אחד: קריאה, החלטה, דיווח. */
  async step(now: number) {
    const down = (await this.io.getDown()) ?? {};
    this.kits.forEach((k, i) => {
      const d = down[SLOTS[i]] ?? {};
      if (d.profile && !validateProfile(d.profile as Profile)) k.profile = d.profile;
      if (d.calibration && Math.abs(d.calibration.dry - d.calibration.wet) >= 100) k.calibration = d.calibration;
      k.tick(now, Object.entries((d.commands ?? {}) as Record<string, Omit<Command, 'id' | 'status'>>).map(([id, c]) => ({ ...c, id, status: 'pending' as const })));
    });
    await this.report(now);
  }
  tick(now: number) { this.kits.forEach((k) => k.tick(now, [])); }

  async report(now: number) {
    const r = this.kits[0].reading(now);
    const up: Record<string, unknown> = {
      lastSeen: { '.sv': 'timestamp' }, tankEmpty: this.kits[0].tankEmpty, mains: false,
      sensors: { light: true, air: false }, ambient: { light: r.light },
    };
    const history = now - this.historyAt >= 3600_000;
    const events: string[] = [], results: [number, string][] = [];
    this.kits.forEach((k, i) => {
      const s = SLOTS[i];
      up[`${s}/latest`] = { at: now, raw: k.raw(), moisture: k.measured() };
      up[`${s}/state`] = {
        ...(k.running && { running: { actuator: k.running.actuator, endsAt: k.running.endsAt, auto: !k.running.commandId } }),
        ...(k.pausedUntil && { pausedUntil: k.pausedUntil }), openSec: k.openSec, decision: k.decision,
      };
      for (const { id, ...e } of k.events) if (!this.sentEvents.has(id)) { events.push(id); up[`${s}/events/${this.boot}_${id.split('-')[1]}`] = JSON.parse(JSON.stringify(e)); }
      for (const x of k.doses) up[`${s}/doses/${x.at}`] = x;
      k.outcomes.forEach((o, id) => {
        const key = `${id}:${o.status}`;
        if (!this.reported[i].has(key)) { results.push([i, key]); up[`${s}/results/${id}`] = JSON.parse(JSON.stringify(o)); }
      });
      if (history && !k.pausedUntil) up[`${s}/history/${Math.floor(now / 1000)}`] = { at: now, raw: k.raw() };
    });
    await this.io.patchUp(up);
    if (history) this.historyAt = now;
    events.forEach((e) => this.sentEvents.add(e));
    results.forEach(([i, key]) => this.reported[i].add(key));
  }
}
