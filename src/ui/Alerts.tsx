import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { alertText, openAlerts, pastAlerts } from '../core/alerts';
import type { KitView } from '../core/types';
import { s, Section, T } from './parts';
import { ago } from './text';
import { useTheme } from './theme';

export function Bell({ count, onPress }: { count: number; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={count ? `התראות, ${count} פתוחות` : 'התראות'} onPress={onPress} style={[a.bell, { backgroundColor: c.pill }]}>
      <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M12 3a6 6 0 0 0-6 6v4l-2 3.5h16L18 13V9a6 6 0 0 0-6-6ZM9.5 19a2.5 2.5 0 0 0 5 0" fill="none" stroke={c.onWall} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
      {count > 0 && <View style={[a.count, { backgroundColor: '#A63A12' }]}><T size={12} bold style={{ color: '#FFFFFF', textAlign: 'center' }}>{`${count}`}</T></View>}
    </Pressable>
  );
}

export function Alerts({ kits, now, onOpen }: { kits: KitView[]; now: number; onOpen: (kitId: string) => void }) {
  const c = useTheme();
  const open = openAlerts(kits, now), past = pastAlerts(kits, now);
  return (
    <>
      <Section first title={open.length ? 'דורש טיפול' : 'אין מה לטפל בו'}>
        {!open.length && <T tone="mute">כשהמיכל יתרוקן, או כשמשהו לא יעבוד, זה יופיע כאן.</T>}
        {open.map((x) => {
          const t = alertText(x.kind);
          return (
            <Pressable key={x.id} accessibilityRole="button" onPress={() => onOpen(x.kitId)} style={({ pressed }) => [a.card, { backgroundColor: c.warnBg, opacity: pressed ? 0.75 : 1 }]}>
              <View style={s.row}><T size={18} bold tone="warn" style={{ flex: 1 }}>{t.title}</T>{x.at !== null && <T size={14} tone="mute">{ago(now - x.at)}</T>}</View>
              <T bold size={15}>{x.plants.join(', ')}</T>
              <T size={15}>{t.todo}</T>
            </Pressable>
          );
        })}
        {open.length > 0 && <T size={14} tone="mute">התראה נסגרת לבד כשהבעיה נפתרת.</T>}
      </Section>
      {past.length > 0 && (
        <Section title="בשבוע האחרון">
          {past.map((x) => <View key={x.id} style={s.row}><T style={{ flex: 1 }}>{x.kind === 'tank_empty' ? alertText(x.kind).title : `${x.plant}: ${alertText(x.kind).title}`}</T><T size={14} tone="mute">{ago(now - x.at)}</T></View>)}
        </Section>
      )}
    </>
  );
}
const a = StyleSheet.create({
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, justifyContent: 'center', paddingHorizontal: 4 },
  card: { borderRadius: 14, padding: 16, gap: 4 },
});
