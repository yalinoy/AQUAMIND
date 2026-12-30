import { memo, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import type { PlantKind } from '../core/types';
import type { Sky } from '../core/weather';
import { plantShapes, type Shape } from './plantShape';
import { SVG_FONT, type Theme } from './theme';

export function useReduceMotion() {
  const [on, set] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(set).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', set);
    return () => sub.remove();
  }, []);
  return on;
}
/** מעבר רך בין ערכים, כדי שהצמח יזדקף ולא יקפוץ. */
function useEased(target: number, still: boolean) {
  const [v, set] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    if (still) { cur.current = target; set(target); return; }
    const from = cur.current, t0 = Date.now();
    if (Math.abs(from - target) < 0.001) return;
    let id = requestAnimationFrame(function step() {
      const p = Math.min(1, (Date.now() - t0) / 900);
      cur.current = from + (target - from) * (1 - (1 - p) ** 3);
      set(cur.current);
      if (p < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [target, still]);
  return v;
}
function usePhase(on: boolean) {
  const [p, set] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => set((x) => (x + 0.06) % 1), 50); return () => clearInterval(t); }, [on]);
  return p;
}

const draw = (shapes: Shape[]) => shapes.map((s, i) => <Path key={i} d={s.d} fill={s.fill ?? 'none'} stroke={s.stroke} strokeWidth={s.width} strokeLinecap="round" />);

export function PlantIcon({ kind, size = 72 }: { kind: PlantKind; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 220 230" accessible={false}>
      {draw(plantShapes(kind, 0, [110, 172]))}
      <Path d="M62 166H158L148 226H72Z" fill="#C8693A" /><Rect x={56} y={160} width={108} height={14} rx={4} fill="#B3572B" />
    </Svg>
  );
}

const Cloud = ({ x, y, k = 1, c }: { x: number; y: number; k?: number; c: string }) => (
  <Path transform={`translate(${x} ${y}) scale(${k})`} d="M14 34a12 12 0 0 1 1-24 18 18 0 0 1 34-2 13 13 0 0 1 4 26Z" fill={c} />
);

function View_({ sky, day }: { sky: Sky | null; day: boolean }) {
  const dull = sky !== null && !['clear', 'partly'].includes(sky);
  const top = !day ? '#14213F' : dull ? '#7F97A6' : '#3F9BE0', low = !day ? '#33456F' : dull ? '#B9C7CD' : '#BFE3F7';
  const cloud = !day ? '#5A6A90' : dull ? '#E3E9EB' : '#FFFFFF';
  return (
    <G clipPath="url(#win)">
      <Defs><LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={top} /><Stop offset="1" stopColor={low} /></LinearGradient></Defs>
      <Rect x={26} y={14} width={150} height={176} fill="url(#sky)" />
      {!dull && day && <Circle cx={66} cy={58} r={20} fill="#FFD84D" />}
      {!dull && !day && <><Circle cx={66} cy={58} r={16} fill="#F4EFD6" /><Circle cx={74} cy={53} r={14} fill={top} />{[[120, 40], [146, 78], [108, 96], [48, 112]].map(([x, y]) => <Circle key={x} cx={x} cy={y} r={1.6} fill="#fff" />)}</>}
      {sky === 'partly' && <Cloud x={76} y={58} k={1.1} c={cloud} />}
      {dull && sky !== 'fog' && <><Cloud x={26} y={36} k={1.2} c={cloud} /><Cloud x={98} y={56} k={1.1} c={cloud} /></>}
      {sky === 'fog' && [50, 78, 106, 134].map((y) => <Rect key={y} x={30} y={y} width={142} height={9} rx={4} fill="#fff" opacity={0.55} />)}
      {(sky === 'rain' || sky === 'storm') && Array.from({ length: 15 }, (_, i) => <Line key={i} x1={36 + (i % 5) * 29} y1={106 + Math.floor(i / 5) * 26 + (i % 2) * 9} x2={31 + (i % 5) * 29} y2={119 + Math.floor(i / 5) * 26 + (i % 2) * 9} stroke="#EAF4FA" strokeWidth={2.4} strokeLinecap="round" />)}
      {sky === 'storm' && <Path d="M104 88L88 122H102L94 150L120 112H106L116 88Z" fill="#FFD84D" />}
      {sky === 'snow' && Array.from({ length: 12 }, (_, i) => <Circle key={i} cx={40 + (i % 4) * 36 + (i % 3) * 5} cy={108 + Math.floor(i / 4) * 26} r={3.2} fill="#fff" />)}
      <Path d="M20 190V166Q60 146 100 162T182 154V190Z" fill={day ? '#5E9E6A' : '#23402F'} />
    </G>
  );
}

export interface SceneProps {
  c: Theme; kind: PlantKind; stress: number; moisture: number | null; min: number; max: number;
  tankEmpty: boolean; running: 'tank' | 'mains' | null; online: boolean; sky: Sky | null; day: boolean; label: string;
}
const PX = 268, TOP = 200, FLOOR = 300; // מרכז העציץ, שפת העציץ והמדף
const JAR_T = 142, JAR_B = 184; // המיכל
const SOIL_TOP = 216, SOIL_BOTTOM = 290;

export const Scene = memo(function Scene(p: SceneProps) {
  const still = useReduceMotion();
  const stress = useEased(p.stress, still);
  const m = useEased(p.moisture ?? 0, still);
  const tank = useEased(p.tankEmpty ? 0.06 : 0.72, still);
  const phase = usePhase(p.running !== null && !still);
  const yOf = (v: number) => SOIL_BOTTOM - ((SOIL_BOTTOM - SOIL_TOP) * v) / 100;
  const shapes = plantShapes(p.kind, stress, [PX, TOP + 6]);
  const wall = p.c.dark ? 0.82 : 1;
  const flow = p.running ? '#2F86E8' : p.c.dark ? '#8C8674' : '#FFF6DF';
  return (
    <Svg width="100%" style={{ aspectRatio: 390 / 312 }} viewBox="0 0 390 312" accessible accessibilityRole="image" accessibilityLabel={p.label}>
      <Defs>
        <ClipPath id="win"><Rect x={26} y={14} width={150} height={176} /></ClipPath>
        <ClipPath id="cut"><Path d={`M${PX - 54} ${SOIL_TOP}H${PX + 54}L${PX + 43} ${SOIL_BOTTOM}H${PX - 43}Z`} /></ClipPath>
        <ClipPath id="jar"><Rect x={42} y={JAR_T} width={56} height={JAR_B - JAR_T} rx={8} /></ClipPath>
      </Defs>

      <G transform="translate(14 2) scale(0.66)">
        <G opacity={wall}><Rect x={18} y={6} width={166} height={192} fill="#FFFDF6" /></G>
        <View_ sky={p.sky} day={p.day} />
        <G opacity={wall}><Rect x={98} y={14} width={6} height={176} fill="#FFFDF6" /><Rect x={26} y={96} width={150} height={6} fill="#FFFDF6" /><Rect x={10} y={194} width={182} height={10} fill="#FFFDF6" /></G>
      </G>

      <Rect x={0} y={FLOOR} width={390} height={12} fill={p.c.shelf} />

      {/* המיכל גבוה מהעציץ, והמים יורדים דרך ברז קטן */}
      <Rect x={16} y={JAR_B} width={112} height={7} fill={p.c.shelf} />
      <Path d={`M28 ${JAR_B + 7}V${JAR_B + 22}L44 ${JAR_B + 7}M116 ${JAR_B + 7}V${JAR_B + 22}L100 ${JAR_B + 7}`} stroke={p.c.shelf} strokeWidth={4} fill="none" />
      <Path d={`M94 ${JAR_B - 7}H176Q232 ${JAR_B - 7} 232 ${TOP - 2}`} fill="none" stroke={flow} strokeWidth={5} strokeLinecap="round" />
      <Rect x={42} y={JAR_T} width={56} height={JAR_B - JAR_T} rx={8} fill="#FFFFFF" opacity={0.55} />
      <G clipPath="url(#jar)"><Rect x={42} y={JAR_B - (JAR_B - JAR_T) * tank} width={56} height={60} fill="#2F86E8" /></G>
      <Rect x={42} y={JAR_T} width={56} height={JAR_B - JAR_T} rx={8} fill="none" stroke="#FFFFFF" strokeWidth={3} />
      <Rect x={140} y={JAR_B - 17} width={24} height={20} rx={4} fill={p.c.dark ? '#D9D2C0' : '#1D2A1F'} /><Circle cx={152} cy={JAR_B - 7} r={4} fill={p.running ? '#5FB4FF' : '#7E8A81'} />

      {/* קופסת הבקר. הנורה ירוקה כשהערכה מחוברת */}
      <Path d={`M108 ${FLOOR - 22}H${PX - 80}Q${PX - 74} ${FLOOR - 22} ${PX - 74} ${FLOOR - 30}`} stroke={p.c.dark ? '#8C8674' : '#1D2A1F'} strokeWidth={2} fill="none" opacity={0.5} />
      <Rect x={44} y={FLOOR - 38} width={66} height={38} rx={6} fill={p.c.dark ? '#D9D2C0' : '#1D2A1F'} /><Circle cx={96} cy={FLOOR - 26} r={4} fill={p.online ? '#5BE08A' : '#8A948C'} />

      {draw(shapes.filter((s) => !s.front))}

      {/* העציץ בחתך: כהה הוא אדמה לחה */}
      <Path d={`M${PX - 66} ${TOP + 8}H${PX + 66}L${PX + 51} ${FLOOR}H${PX - 51}Z`} fill={p.c.dark ? '#D8D2C4' : '#FFFDF6'} />
      <G clipPath="url(#cut)">
        <Rect x={PX - 60} y={SOIL_TOP} width={120} height={80} fill="#9A6A42" />
        {p.moisture !== null && <Rect x={PX - 60} y={yOf(m)} width={120} height={90} fill="#46291A" />}
        {[p.min, p.max].map((v, i) => <Path key={i} d={`M${PX - 60} ${yOf(v)}h24M${PX + 60} ${yOf(v)}h-24`} stroke="#FFD27A" strokeWidth={2.4} />)}
      </G>
      <Rect x={PX - 72} y={TOP} width={144} height={14} rx={4} fill={p.c.dark ? '#C4BCA9' : '#EFE6D2'} />
      <SvgText x={PX} y={264} fontSize={28} fontWeight="700" fontFamily={SVG_FONT} fill="#FFFFFF" textAnchor="middle">{p.moisture === null ? '--' : `${Math.round(m)}%`}</SvgText>

      {/* חיישן הלחות נעוץ באדמה */}
      <Rect x={PX + 44} y={176} width={14} height={32} rx={4} fill="#26332A" />

      {draw(shapes.filter((s) => s.front))}
      {p.running && [0, 0.5].map((o) => { const t = still ? o : (phase + o) % 1; return <Circle key={o} cx={232} cy={200 + t * 14} r={3.6} fill="#2F86E8" opacity={1 - t * 0.6} />; })}
    </Svg>
  );
});
