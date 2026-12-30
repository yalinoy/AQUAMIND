import type { PlantKind } from '../core/types';

/** גאומטריית הצמח. קלט: סוג ורמת נבילה 0 עד 1. פלט: צורות מוכנות לציור. */
export interface Shape { d: string; fill?: string; stroke?: string; width?: number; front?: boolean }
type P = [number, number];
const rad = (a: number) => (a * Math.PI) / 180;
const f = (n: number) => n.toFixed(1);
const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
export function mix(a: string, b: string, t: number) {
  const x = hex(a), y = hex(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
// u לאורך העלה, v לרוחבו. זווית 0 היא למעלה, חיובית ימינה.
const place = ([x, y]: P, a: number, len: number) => (u: number, v: number) =>
  `${f(x + len * (u * Math.sin(rad(a)) + v * Math.cos(rad(a))))} ${f(y - len * (u * Math.cos(rad(a)) - v * Math.sin(rad(a))))}`;

type Side = (at: (u: number, v: number) => string, s: 1 | -1) => string;
const ovate: Side = (at, s) => `M${at(0, 0)}C${at(0.15, s * 0.36)} ${at(0.7, s * 0.4)} ${at(1, 0)}Z`;
const heart: Side = (at, s) => `M${at(0.08, 0)}C${at(-0.22, s * 0.2)} ${at(0.02, s * 0.56)} ${at(0.42, s * 0.42)}C${at(0.7, s * 0.32)} ${at(0.88, s * 0.12)} ${at(1, 0)}Z`;
const split: Side = (at, s) => {
  const w = (u: number) => s * 0.52 * Math.sqrt(Math.max(0, 1 - ((u - 0.32) / 0.74) ** 2));
  const lobes: P[] = [[-0.02, 0.3], [0.34, 0.5], [0.54, 0.69], [0.73, 1]];
  return `M${at(0.08, 0)}` + lobes.map(([a, b], i) =>
    `L${at(i ? a - 0.05 : a, i ? w(a) * 0.32 : s * 0.12)}C${at(a, w(a) * 1.15)} ${at(b - 0.02, w(b) * 1.2)} ${i === 3 ? at(1, 0) : at(b - 0.05, w(b) * 0.36)}`).join('') + 'Z';
};

const DRY = '#A98338';
interface Look { side: Side; a: string; b: string; rib: string }
const LOOK: Record<Exclude<PlantKind, 'aloe'>, Look> = {
  basil: { side: ovate, a: '#3E9A4A', b: '#2F8040', rib: '#8CCB7E' },
  monstera: { side: split, a: '#1F6B43', b: '#185637', rib: '#5FA87C' },
  pothos: { side: heart, a: '#4C9C4F', b: '#3A8443', rib: '#D8E48E' },
};
function leaf(k: Look, p: P, a: number, len: number, stress: number, shade: number, front = false): Shape[] {
  const at = place(p, a, len * (1 - 0.12 * stress));
  const tint = (c: string) => mix(mix(c, '#0E3A26', shade), DRY, stress * 0.75);
  return [
    { d: k.side(at, 1), fill: tint(k.a), front }, { d: k.side(at, -1), fill: tint(k.b), front },
    { d: `M${at(0.08, 0)}L${at(0.92, 0)}`, stroke: tint(k.rib), width: 1.2, front },
  ];
}

/** גבעול שמתכופף ככל שהצמח צמא. */
function stem(base: P, a: number, len: number, stress: number) {
  const dir = a < 0 ? -1 : 1;
  const L = len * (1 - 0.18 * stress);
  const end = a + dir * stress * 48;
  const c: P = [base[0] + L * 0.62 * Math.sin(rad(a * 0.5)), base[1] - L * 0.62 * Math.cos(rad(a * 0.5))];
  const e: P = [base[0] + L * Math.sin(rad(end)), base[1] - L * Math.cos(rad(end))];
  const on = (t: number): P => [0, 1].map((i) => (1 - t) ** 2 * base[i] + 2 * t * (1 - t) * c[i] + t * t * e[i]) as P;
  return { d: `M${f(base[0])} ${f(base[1])}Q${f(c[0])} ${f(c[1])} ${f(e[0])} ${f(e[1])}`, on, dir, end };
}

export function plantShapes(kind: PlantKind, stress: number, [x, y]: P): Shape[] {
  const out: Shape[] = [];
  const line = (c: string) => mix(c, DRY, stress * 0.7);
  if (kind === 'basil') {
    const stems: P[] = [[-30, 104], [30, 108], [-15, 134], [16, 128], [1, 152]];
    stems.forEach(([a, len], i) => {
      const st = stem([x + a * 0.5, y], a, len, stress);
      out.push({ d: st.d, stroke: line('#5C8F4A'), width: 3.2 });
      const shade = 0.35 - i * 0.085;
      [0.42, 0.68].forEach((t, j) => [-1, 1].forEach((d) =>
        out.push(...leaf(LOOK.basil, st.on(t), st.end * 0.6 + d * (62 + stress * 62), 40 - j * 5, stress, shade))));
      [-1, 1].forEach((d) => out.push(...leaf(LOOK.basil, st.on(0.97), st.end + d * (30 + stress * 85), 34, stress, shade * 0.5)));
      out.push(...leaf(LOOK.basil, st.on(0.98), st.end + st.dir * stress * 80, 25, stress, 0));
    });
  } else if (kind === 'monstera') {
    const stems: [number, number, number][] = [[-40, 78, 50], [38, 76, 50], [-20, 118, 58], [20, 114, 58], [1, 92, 64], [-62, 46, 42], [60, 46, 42]];
    stems.forEach(([a, len, size], i) => {
      const st = stem([x + a * 0.25, y], a, len, stress);
      out.push({ d: st.d, stroke: line('#3F7F55'), width: 3.6 });
      out.push(...leaf(LOOK.monstera, st.on(1), a * 1.1 + st.dir * (14 + stress * 92), size, stress, 0.3 - i * 0.045));
    });
  } else if (kind === 'pothos') {
    const stems: P[] = [[-46, 62], [46, 64], [-18, 88], [22, 84], [0, 66]];
    stems.forEach(([a, len], i) => {
      const st = stem([x + a * 0.4, y], a, len, stress);
      out.push({ d: st.d, stroke: line('#6FA05A'), width: 2.8 });
      out.push(...leaf(LOOK.pothos, st.on(1), a + st.dir * (30 + stress * 80), 46, stress, 0.25 - i * 0.05));
    });
    [-1, 1].forEach((d) => {
      const c: P[] = [[x + d * 34, y], [x + d * 76, y - 44], [x + d * 92, y + 12], [x + d * (84 - 8 * stress), y + (d < 0 ? 62 : 80)]];
      const on = (t: number): P => [0, 1].map((k) => (1 - t) ** 3 * c[0][k] + 3 * t * (1 - t) ** 2 * c[1][k] + 3 * t * t * (1 - t) * c[2][k] + t ** 3 * c[3][k]) as P;
      out.push({ d: `M${c[0].map(f).join(' ')}C${c.slice(1).map((p) => p.map(f).join(' ')).join(' ')}`, stroke: line('#6FA05A'), width: 2.6, front: true });
      [0.35, 0.58, 0.78, 0.98].forEach((t, i) => out.push(...leaf(LOOK.pothos, on(t), d * (i % 2 ? 128 : 176) + d * stress * 14, 34 - i * 2, stress, 0.12, true)));
    });
  } else {
    const blades: [number, number, number][] = [[-58, 92, 12], [58, 94, 12], [-38, 118, 14], [40, 120, 14], [-18, 138, 15], [20, 134, 15], [1, 126, 16]];
    blades.forEach(([a, len, w], i) => {
      const dir = a < 0 ? -1 : 1;
      const L = len * (1 - 0.06 * stress), end = a * 0.72 + dir * stress * 22, W = w * (1 - 0.35 * stress);
      const bx = x + a * 0.45;
      const tip: P = [bx + L * Math.sin(rad(end)), y - L * Math.cos(rad(end))];
      const mid: P = [bx + L * 0.5 * Math.sin(rad(a)), y - L * 0.5 * Math.cos(rad(a))];
      const nx = Math.cos(rad(a)) * W, ny = Math.sin(rad(a)) * W;
      const half = (s: number) => `M${f(bx)} ${f(y)}L${f(bx + s * W)} ${f(y)}Q${f(mid[0] + s * nx)} ${f(mid[1] + s * ny)} ${f(tip[0])} ${f(tip[1])}Q${f(mid[0])} ${f(mid[1])} ${f(bx)} ${f(y)}Z`;
      const tint = (c: string) => mix(mix(c, '#1E4B40', 0.35 - i * 0.055), '#B5763F', stress * 0.6);
      out.push({ d: half(1), fill: tint('#7DB79A') }, { d: half(-1), fill: tint('#62A084') });
    });
  }
  return out;
}
