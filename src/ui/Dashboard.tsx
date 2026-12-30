import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { insight, plantStress, sensorFeedback, withLatest } from '../core/insight';
import { commandStatus, isActive, isOnline, level, validMoisture } from '../core/rules';
import type { KitView } from '../core/types';
import { store, useCity, useForecast, useKits, useNow } from '../store';
import { MoistureChart } from './MoistureChart';
import { openAlerts } from '../core/alerts';
import { listenPush } from '../push';
import { useSession } from '../session';
import { Alerts, Bell } from './Alerts';
import { Identify } from './Identify';
import { AddBoardForm } from './Onboard';
import { Button, s, Section, T } from './parts';
import { Scene } from './Scene';
import { Calibrate } from './Calibrate';
import { Settings } from './Settings';
import { Sheet } from './Sheet';
import { forecastOf, Water, waterLine } from './Water';
import { ago, commandText, decisionText, eventText } from './text';
import { GUTTER, useTheme } from './theme';
import { WeatherSection } from './Weather';

const tap = () => { if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); };

/** לחות ומיכל קיימים בכל ערכה. שאר השורות תלויות במה שמחובר. */
function basics(k: KitView) {
  const lv = level(k), m = k.latest.moisture;
  return [
    { id: 'soil', label: 'לחות הקרקע', value: validMoisture(m) ? `${Math.round(m)}%` : '--', state: lv, note: lv === 'fault' ? 'אין קריאה מהחיישן' : lv === 'dry' ? 'יבש לו, צריך מים' : lv === 'wet' ? 'רטוב מדי, מחכים' : `בטווח שבחרתם, ${k.profile.minMoisture}% עד ${k.profile.maxMoisture}%` },
    { id: 'tank', label: 'מיכל המים', value: k.latest.tankEmpty ? 'ריק' : 'יש מים', state: k.latest.tankEmpty ? 'low' : 'ok', note: k.latest.tankEmpty ? 'צריך למלא' : 'מעל המצוף' },
  ];
}

type SheetId = 'settings' | 'calibrate' | 'water' | 'alerts' | 'identify' | 'add';
const TITLES: Partial<Record<SheetId, string>> = { calibrate: 'כיול החיישן', water: 'מים וחופשה', alerts: 'התראות', identify: 'זיהוי צמח', add: 'צירוף ערכה' };

export function Dashboard() {
  const c = useTheme();
  const kits = useKits();
  const now = useNow();
  const [id, setId] = useState(kits[0].id);
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const session = useSession();
  const [city, setCity] = useCity();
  const fc = useForecast(city);
  const pills = useRef<ScrollViewInstance>(null);
  const inset = useSafeAreaInsets();

  useEffect(() => listenPush((k) => { setId(k); setSheet(null); }), []);
  const alerts = openAlerts(kits, now).length;

  const kit = kits.find((k) => k.id === id) ?? kits[0];
  const r = kit.latest;
  const online = isOnline(kit, now);
  const say = insight(kit, now);
  const last = kit.commands.filter((x) => x.action === 'dose' && !x.measure).at(-1);
  const st = last && commandStatus(last, now);
  const waiting = !!last && isActive(last, now);
  const failed = st === 'rejected' || st === 'expired';
  const recent = !!last && (waiting || now - last.issuedAt < 5 * 60_000);
  const dose = kit.profile.doseSec;
  const hour = new Date(now).getHours();
  const rows = [...basics(kit), ...sensorFeedback(r, kit.plant.kind, hour, kit.sensors)].sort((a, b) => Number(a.state === 'ok') - Number(b.state === 'ok'));
  const moisture = validMoisture(r.moisture) ? r.moisture : null;
  const cannot = kit.pausedUntil !== null || waiting || !online || moisture === null; // ההחלטה הסופית תמיד בערכה
  const water = (a: 'tank' | 'mains') => { tap(); store.sendDose(kit.id, a); };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: inset.bottom + 32, backgroundColor: c.bg }} style={{ backgroundColor: c.wall }}>
        <View style={{ backgroundColor: c.wall, paddingTop: inset.top + 8 }}>
          <View style={[s.row, d.top]}>
            <ScrollView ref={pills} horizontal onContentSizeChange={() => pills.current?.scrollToEnd({ animated: false })} showsHorizontalScrollIndicator={false} contentContainerStyle={d.pills} style={{ flex: 1 }}>
              {kits.map((k) => {
                const on = k.id === kit.id;
                const bad = !on && insight(k, now).tone === 'warn';
                return (
                  <Pressable key={k.id} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${k.plant.name}${bad ? ', צריך טיפול' : ''}`}
                    onPress={() => setId(k.id)} style={[d.pill, { backgroundColor: on ? c.onWall : c.pill }]}>
                    <T bold style={{ color: on ? c.wall : c.onWall }}>{k.plant.name}</T>
                    {bad && <View style={[d.dot, { backgroundColor: c.dark ? '#FFA27D' : '#A63A12' }]} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            <Bell count={alerts} onPress={() => setSheet('alerts')} />
            <Pressable accessibilityRole="button" onPress={() => setSheet('settings')} style={[d.pill, { backgroundColor: c.pill }]}><T tone="onWall">הגדרות</T></Pressable>
          </View>
          <Scene
            c={c} kind={kit.plant.kind} stress={plantStress(r.moisture, kit.profile)} moisture={moisture}
            min={kit.profile.minMoisture} max={kit.profile.maxMoisture} tankEmpty={r.tankEmpty} running={kit.running?.actuator ?? null}
            online={online} sky={fc.data?.now.sky ?? null} day={fc.data?.now.day ?? (hour >= 6 && hour < 18)}
            label={`הדמיה של ${kit.plant.name}. לחות קרקע ${moisture === null ? 'לא ידועה' : `${Math.round(moisture)} אחוז`}. ${r.tankEmpty ? 'המיכל ריק' : 'יש מים במיכל'}`}
          />
        </View>

        <View style={d.main}>
          <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
            <T size={34} bold tone={say.tone === 'warn' ? 'warn' : 'ink'} accessibilityRole="header">{say.title}</T>
            <T size={17} tone="mute">{say.detail}</T>
          </View>
          {kit.running
            ? <Button kind="stop" label="עצירה" onPress={() => { tap(); store.sendStop(kit.id); }} />
            : <Button label={waiting ? 'מחכים לערכה' : `השקיה, ${dose} שנ׳`} disabled={cannot || r.tankEmpty} onPress={() => water('tank')} />}
          {kit.hasMains && !kit.running && <Button kind="quiet" label={`השקיה מהברז הביתי, ${dose} שנ׳`} disabled={cannot} onPress={() => water('mains')} />}
          {recent && last && st && <T size={15} tone={failed ? 'warn' : 'mute'}>{commandText(last, st)}</T>}
          {kit.calibration.at === 0 && !kit.pausedUntil && (
            <Pressable accessibilityRole="button" onPress={() => setSheet('calibrate')} style={[d.note, { backgroundColor: c.warnBg }]}>
              <T size={15} style={{ flex: 1 }}>חיישן הלחות עוד לא כויל, והאחוזים לא מדויקים.</T><T size={15} bold tone="warn">לכייל</T>
            </Pressable>
          )}
        </View>

        <Section title="מה החיישנים אומרים" aside={<T size={14} tone="mute">{online ? 'עכשיו' : ago(now - kit.lastSeen)}</T>}>
          <View>
            {rows.map((x, i) => (
              <View key={x.id} style={[s.row, d.sensor, i > 0 && { borderTopWidth: 1, borderTopColor: c.line }]} accessible accessibilityLabel={`${x.label}: ${x.value}. ${x.note}`}>
                <View style={{ flex: 1 }}>
                  <T bold>{x.label}</T>
                  <T size={15} tone={x.state === 'ok' ? 'mute' : 'warn'}>{x.note}</T>
                </View>
                <T size={21} bold tone={x.state === 'ok' ? 'ink' : 'warn'} style={d.num}>{x.value}</T>
              </View>
            ))}
          </View>
        </Section>

        <Section title="מים וחופשה">
          <T>{waterLine(forecastOf(kit, now))}</T>
          <Button kind="quiet" label={kit.tank ? 'נוסעים? בדקו אם המים יספיקו' : 'להגדיר את המיכל'} onPress={() => setSheet('water')} />
        </Section>

        <WeatherSection city={city} data={fc.data} failed={fc.failed} retry={fc.retry} placement={kit.plant.placement} />

        <Section title="לחות הקרקע השבוע">
          <MoistureChart points={withLatest(kit)} profile={kit.profile} />
          <T size={14} tone="mute">הפס מסמן את הטווח שבחרתם. כל עלייה היא השקיה.</T>
        </Section>

        <Section title="יומן החלטות">
          <View style={s.row}><T bold style={{ flex: 1 }}>{decisionText(kit.decision)}</T><T size={14} tone="mute">{online ? 'עכשיו' : ago(now - kit.lastSeen)}</T></View>
          {kit.events.slice(0, 7).map((e) => (
            <View key={e.id} style={s.row}><T style={{ flex: 1 }}>{eventText(e)}</T><T size={14} tone="mute">{ago(now - e.at)}</T></View>
          ))}
        </Section>
      </ScrollView>
      <Sheet visible={sheet !== null} scrollKey={sheet ?? ''} onClose={() => setSheet(null)} action={sheet === 'calibrate' || sheet === 'identify' || sheet === 'add' ? 'ביטול' : 'סיום'}
        title={(sheet && TITLES[sheet]) ?? kit.plant.name}>
        {sheet === 'settings' && <Settings key={kit.id} kit={kit} city={city} onCity={setCity} onCalibrate={() => setSheet('calibrate')} onIdentify={() => setSheet('identify')} onAdd={() => setSheet('add')} />}
        {sheet === 'alerts' && <Alerts kits={kits} now={now} onOpen={(k) => { setId(k); setSheet(null); }} />}
        {sheet === 'identify' && <Identify key={kit.id} kit={kit} onDone={() => setSheet(null)} />}
        {sheet === 'add' && session.mode === 'live' && <View style={{ padding: GUTTER, gap: 14 }}><AddBoardForm uid={session.store.uid} onDone={() => setSheet(null)} /></View>}
        {sheet === 'calibrate' && <Calibrate key={kit.id} kit={kit} now={now} onDone={() => setSheet(null)} />}
        {sheet === 'water' && <Water key={kit.id} kit={kit} now={now} />}
      </Sheet>
    </View>
  );
}

const d = StyleSheet.create({
  top: { paddingHorizontal: GUTTER, paddingBottom: 6 },
  pills: { flexDirection: 'row-reverse', gap: 8, flexGrow: 1 },
  pill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, justifyContent: 'center' },
  dot: { position: 'absolute', top: 6, left: 8, width: 9, height: 9, borderRadius: 5 },
  main: { padding: GUTTER, paddingTop: 22, paddingBottom: 26, gap: 14 },
  note: { flexDirection: 'row-reverse', gap: 12, alignItems: 'center', borderRadius: 12, padding: 14, minHeight: 48 },
  sensor: { paddingVertical: 12 },
  num: { fontVariant: ['tabular-nums'] },
});
