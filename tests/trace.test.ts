// מריץ תרחישים אקראיים בסימולטור ושומר את ההחלטות. קוד הבקר מריץ אותם שוב וחייב להחליט אותו דבר.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SimBoard, SimKit } from '../src/sim/SimKit';
import { FACTORY } from '../src/sim/SimStore';
import type { Command } from '../src/core/types';

it('יוצר תרחישי השוואה לקוד הבקר', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <V,>(a: V[]) => a[Math.floor(rnd() * a.length)];
  const out: string[] = [];
  const seen = new Set<string>();
  for (let run = 0; run < 60; run++) {
    let now = new Date(2026, 11, 30, Math.floor(rnd() * 24)).getTime();
    const board = new SimBoard();
    const kits = [0, 1].map((i) => new SimKit({
      id: `k${i}`, boardId: 'b', name: '', hasMains: i === 0, sensors: [], moisture: 20 + rnd() * 40, gain: pick([0.5, 1.6, 3]),
      profile: { minMoisture: 30, maxMoisture: 60, doseSec: pick([3, 5, 10]) }, sensor: FACTORY, factory: FACTORY,
    }, now, board));
    out.push(`R ${kits.map((k) => k.cfg.profile.doseSec).join(' ')}`);
    let n = 0;
    for (let t = 0; t < 700; t++) {
      now += pick([1000, 1000, 1000, 5000, 30_000, 120_000]);
      if (rnd() < 0.01) board.waterMl = pick([0, 60, 1000]);
      kits.forEach((k, i) => {
        if (rnd() < 0.01) k.brokenHose = !k.brokenHose;
        if (rnd() < 0.01) k.moisture = pick([5, 25, 45, 80, -40]);
        if (rnd() < 0.01) k.probe = pick(['soil', 'soil', 'air', 'wet']);
        const inbox: Command[] = [];
        while (rnd() < 0.06) inbox.push({
          id: `c${run}_${n++}`, action: pick(['dose', 'dose', 'dose', 'stop', 'pause', 'resume']), actuator: pick(['tank', 'tank', 'mains']),
          durationSec: pick([1, 4, 10, 11, 0]), issuedAt: now - pick([0, 1000, 29_000, 31_000]), status: 'pending', measure: rnd() < 0.15,
        });
        const before = new Set(k.events.map((e) => e.id)), doses = k.doses.at(-1);
        k.tick(now, inbox);
        const d = new Date(now), fresh = k.events.filter((e) => !before.has(e.id)).reverse();
        out.push(`T ${i} ${now} ${d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate()} ${d.getHours()} ${k.raw()} ${k.tankEmpty ? 1 : 0} ${inbox.length}`);
        for (const c of inbox) {
          const o = k.outcomes.get(c.id)!;
          out.push(`C ${c.id} ${c.action} ${c.actuator} ${c.durationSec} ${c.issuedAt} ${c.measure ? 1 : 0} ${o.status} ${o.reason ?? '-'}`);
          seen.add(`${o.status}:${o.reason ?? ''}`);
        }
        const learned = k.doses.at(-1) !== doses ? k.doses.at(-1)!.rawAfter.toFixed(3) : '-';
        out.push(`E ${k.running ? k.running.actuator : 'none'} ${k.pausedUntil ? 1 : 0} ${k.decision.why} ${k.openSec.toFixed(3)} ${learned} ${fresh.length} ${fresh.map((e) => `${e.type}/${e.reason ?? '-'}/${e.seconds ?? 0}`).join(' ')}`);
        seen.add(k.decision.why);
      });
    }
  }
  // התרחישים חייבים לכסות את כל סוגי ההחלטות, אחרת ההשוואה לא שווה כלום
  for (const s of ['above_min', 'watering', 'soaking', 'tank_empty', 'daily_limit', 'sensor_fault', 'paused', 'no_rise', 'busy',
    'rejected:tank_empty', 'rejected:busy', 'rejected:paused', 'rejected:bad_duration', 'rejected:no_mains', 'expired:too_old', 'done:stopped']) expect(seen).toContain(s);
  mkdirSync('firmware/test_host', { recursive: true });
  writeFileSync('firmware/test_host/trace.txt', out.join('\n') + '\n');
});
