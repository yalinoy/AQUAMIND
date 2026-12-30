import { readFileSync } from 'node:fs';
// @ts-expect-error אין טיפוסים לחבילה
import targaryen from 'targaryen';
import type { Db } from '../src/cloud/db';

/** מסד בזיכרון שאוכף את קובץ ההרשאות האמיתי על כל קריאה וכתיבה. */
export class Cloud {
  now = new Date(2026, 11, 30, 12).getTime();
  private base: any;
  private watchers = new Set<() => void>();
  constructor(data: object) { this.base = targaryen.database(JSON.parse(readFileSync('firebase/database.rules.json', 'utf8')), data, this.now); }
  value(path: string) { return path.split('/').filter(Boolean).reduce((v: any, k) => v?.[k] ?? null, this.base.root.$value()); }
  private stamp(v: unknown): unknown {
    if (!v || typeof v !== 'object') return v;
    if ((v as any)['.sv'] === 'timestamp') return this.now;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.stamp(x)]));
  }
  client(uid: string | null): Db & { online: boolean } {
    const cloud = this;
    const as = () => cloud.base.as(uid ? { uid } : null);
    const read = (path: string) => { if (!as().read(`/${path}`, { now: cloud.now }).allowed) throw new Error(`denied read ${path}`); return cloud.value(path); };
    return {
      online: true,
      connected() { return this.online; },
      offset: () => 0,
      async get(path) { return read(path); },
      watch(path, cb, opts) {
        let last: string | undefined;
        const run = () => {
          let v = read(path);
          if (v && opts) {
            const rows = Object.entries(v) as [string, any][];
            rows.sort((a, b) => (opts.by ? a[1][opts.by] - b[1][opts.by] : 0) || (a[0] < b[0] ? -1 : 1));
            v = Object.fromEntries(rows.slice(-opts.last));
          }
          const s = JSON.stringify(v);
          if (s !== last) { last = s; cb(v); }
        };
        run();
        cloud.watchers.add(run);
        return () => { cloud.watchers.delete(run); };
      },
      async update(values) {
        const r = as().update('/', cloud.stamp(values), { now: cloud.now });
        if (!r.allowed) throw new Error(`denied write ${Object.keys(values)}`);
        cloud.base = r.newDatabase;
        [...cloud.watchers].forEach((f) => f());
      },
    };
  }
}
