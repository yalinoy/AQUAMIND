import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { MoisturePoint, Profile } from '../core/types';
import { s, T } from './parts';
import { SVG_FONT, useTheme } from './theme';

const H = 160, WEEK = 168 * 3600_000;
/** שבוע של לחות קרקע. הזמן רץ משמאל לימין: בכיוון ההפוך ייבוש נראה כמו עלייה. */
export function MoistureChart({ points, profile }: { points: MoisturePoint[]; profile: Profile }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const end = points.at(-1)?.at ?? 0;
  const x = (t: number) => w - 8 - ((end - t) / WEEK) * (w - 16);
  const y = (m: number) => H - (Math.min(100, m) / 100) * H;
  const vals = points.map((p) => p.moisture);
  const label = vals.length ? `לחות הקרקע בשבוע האחרון, בין ${Math.round(Math.min(...vals))} ל-${Math.round(Math.max(...vals))} אחוז` : 'אין עדיין היסטוריה';
  if (points.length < 2) return <T tone="mute">הגרף יופיע אחרי כמה שעות של מדידות.</T>;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={label}>
      {w > 0 && (
        <Svg width={w} height={H}>
          <Rect x={0} y={y(profile.maxMoisture)} width={w} height={y(profile.minMoisture) - y(profile.maxMoisture)} fill={c.band} />
          {[profile.minMoisture, profile.maxMoisture].map((m, i) => (
            <SvgText key={i} x={6} y={y(m) + (i ? -6 : 16)} fontSize={13} fontFamily={SVG_FONT} fill={c.mute}>{`${m}%`}</SvgText>
          ))}
          <Line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} stroke={c.line} />
          <Path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.moisture).toFixed(1)}`).join('')} fill="none" stroke={c.water} strokeWidth={2.6} strokeLinejoin="round" />
          <Circle cx={x(end)} cy={y(points.at(-1)!.moisture)} r={5} fill={c.water} />
        </Svg>
      )}
      <View style={s.row}><T size={13} tone="mute">עכשיו</T><T size={13} tone="mute">לפני שבוע</T></View>
    </View>
  );
}
