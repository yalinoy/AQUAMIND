import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextProps } from 'react-native';
import { GUTTER, useTheme } from './theme';

type Tone = 'ink' | 'mute' | 'warn' | 'leaf' | 'onWall';
// הפריסה כתובה מימין לשמאל במפורש, כדי שתיראה זהה בכל שפת מכשיר.
export function T({ style, tone = 'ink', size = 16, bold, ...p }: TextProps & { tone?: Tone; size?: number; bold?: boolean }) {
  const c = useTheme();
  return <Text {...p} maxFontSizeMultiplier={1.6} style={[s.text, { color: c[tone], fontSize: size, lineHeight: Math.round(size * (size > 24 ? 1.15 : 1.4)) }, bold && s.bold, style]} />;
}

export function Button({ label, onPress, kind = 'primary', disabled }: {
  label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'stop'; disabled?: boolean;
}) {
  const c = useTheme();
  const bg = kind === 'primary' ? c.water : kind === 'stop' ? '#A63A12' : c.field;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: disabled ? c.field : bg, opacity: pressed ? 0.75 : 1 }]}>
      <T size={17} bold style={{ textAlign: 'center', color: disabled ? c.mute : kind === 'quiet' ? c.ink : c.onWater }}>{label}</T>
    </Pressable>
  );
}

export function Section({ title, aside, children, first }: { title: string; aside?: ReactNode; children: ReactNode; first?: boolean }) {
  const c = useTheme();
  return (
    <View style={[s.section, !first && { borderTopWidth: 1, borderTopColor: c.line }]}>
      <View style={s.row}><T size={21} bold accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</T>{aside}</View>
      {children}
    </View>
  );
}

export function Choice<V extends string>({ options, value, onChange }: { options: [V, string][]; value: V; onChange: (v: V) => void }) {
  const c = useTheme();
  return (
    <View style={[s.choice, { backgroundColor: c.field }]}>
      {options.map(([v, label]) => (
        <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)}
          style={[s.option, v === value && { backgroundColor: c.leaf }]}>
          <T bold={v === value} style={{ textAlign: 'center', color: v === value ? c.bg : c.ink }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

export function Stepper({ label, value, onStep, n = 1 }: { label: string; value: string; onStep: (n: number) => void; n?: number }) {
  const c = useTheme();
  const btn = (sign: string, verb: string, v: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${verb}`} onPress={() => onStep(v)} style={({ pressed }) => [s.step, { backgroundColor: c.field }, pressed && { opacity: 0.6 }]}><T size={22} style={{ textAlign: 'center' }}>{sign}</T></Pressable>
  );
  return <View style={s.row}><T style={{ flex: 1 }}>{label}</T>{btn('+', 'להוסיף', n)}<T bold style={s.val}>{value}</T>{btn('−', 'להפחית', -n)}</View>;
}

export const s = StyleSheet.create({
  text: { textAlign: 'right', writingDirection: 'rtl' },
  bold: { fontWeight: '700' },
  btn: { minHeight: 54, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 10, justifyContent: 'center' },
  section: { paddingVertical: 24, marginHorizontal: GUTTER, gap: 14 },
  row: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  choice: { flexDirection: 'row-reverse', borderRadius: 14, padding: 4 },
  step: { width: 46, height: 46, borderRadius: 13, justifyContent: 'center' },
  val: { minWidth: 58, textAlign: 'center' },
  option: { flex: 1, minHeight: 44, borderRadius: 11, justifyContent: 'center' },
});
