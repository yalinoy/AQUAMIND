import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { dryRate, hoursUntilDry, withLatest } from '../core/insight';
import { learnDose, tankForecast, tripVerdict } from '../core/learn';
import { commandStatus, isActive, isOnline } from '../core/rules';
import { MEASURE_SEC } from '../core/limits';
import type { KitView } from '../core/types';
import { sim, store } from '../store';
import { Button, s, Section, Stepper, T } from './parts';
import { commandText } from './text';
import { useTheme } from './theme';

/** כל הצמחים שעל אותו בקר שותים מאותו מיכל. */
export function forecastOf(kit: KitView, now: number) {
  const plants = store.getKits().filter((k) => k.boardId === kit.boardId);
  return tankForecast({
    tank: kit.tank, openSec: totalOpen(kit), tankEmpty: kit.latest.tankEmpty,
    plants: plants.map((k) => {
      const learned = learnDose(k.doses, k.calibration, k.profile);
      const h = withLatest(k);
      return { perSec: learned.ok ? learned.perSec : null, dryPerHour: dryRate(h, now), hoursToFirst: hoursUntilDry(h, k.profile.minMoisture, now) };
    }),
  });
}
const totalOpen = (kit: KitView) => store.getKits().filter((k) => k.boardId === kit.boardId).reduce((n, k) => n + k.openSec, 0);
export const daysText = (d: number) => (d < 1.5 ? 'כיום אחד' : d < 2.5 ? 'כיומיים' : `כ-${Math.floor(d)} ימים`);
export function waterLine(f: ReturnType<typeof forecastOf>): string {
  if (f.ok) return f.mlLeft <= 0 ? 'המיכל ריק.' : `המים יספיקו ל${daysText(f.days)}.`;
  return {
    tank: 'ספרו לנו כמה מים נכנסים למיכל, ונגיד לכמה ימים הם יספיקו.',
    dose: 'צריך עוד כמה השקיות כדי לדעת כמה מים הצמח שותה.',
    drying: 'השקינו לאחרונה. בעוד כמה שעות נדע באיזה קצב האדמה מתייבשת.',
  }[f.why];
}

export function Water({ kit, now }: { kit: KitView; now: number }) {
  const [days, setDays] = useState(7);
  const f = forecastOf(kit, now);
  const v = f.ok ? tripVerdict(f, days) : null;
  const verdict = v && f.ok && {
    ok: ['המים יספיקו', `יש מים ל${daysText(f.days)}.`],
    tight: ['גבולי', `יש מים ל${daysText(f.days)}. בימים חמים זה עלול לא להספיק, אז מלאו לפני הנסיעה.`],
    short: ['לא יספיק', f.overLimit ? 'הצמח שותה יותר ממה שמותר להשקות ביום. בקשו ממישהו לבדוק אותו.' : `חסרים כ-${v.missingMl} מ״ל.${kit.tank && days * f.mlPerDay * 1.2 > kit.tank.ml ? ' גם מיכל מלא לא בטוח יספיק. בקשו ממישהו למלא באמצע.' : ' מלאו את המיכל לפני הנסיעה.'}`],
  }[v.level];
  return (
    <>
      <Section first title="כמה זמן תהיו בחוץ?">
        <Stepper label="ימים" value={`${days}`} onStep={(n) => setDays(Math.min(60, Math.max(1, days + n)))} />
        {verdict
          ? <View style={{ gap: 4 }} accessibilityLiveRegion="polite"><T size={28} bold tone={v!.level === 'ok' ? 'leaf' : 'warn'}>{verdict[0]}</T><T>{verdict[1]}</T></View>
          : <T>{waterLine(f)}</T>}
        {kit.calibration.at === 0 && <T tone="warn" size={15}>החיישן עוד לא כויל. כדאי לכייל לפני שסומכים על ההשקיה האוטומטית.</T>}
        {!isOnline(kit, now) && <T tone="warn" size={15}>הערכה מנותקת, והחישוב לפי הנתונים האחרונים שהגיעו.</T>}
        <T size={14} tone="mute">זו הערכה לפי קצב הייבוש האחרון. ההשקיה עצמה לא משתנה.</T>
      </Section>
      <TankSetup kit={kit} now={now} />
    </>
  );
}

const num = (t: string) => { const n = Number(t.replace(',', '.')); return t.trim() && Number.isFinite(n) ? n : null; };
function TankSetup({ kit, now }: { kit: KitView; now: number }) {
  const c = useTheme();
  const [ml, setMl] = useState(kit.tank ? String(kit.tank.ml) : '');
  const [cup, setCup] = useState(kit.tank ? String(Math.round(kit.tank.mlPerSec * MEASURE_SEC)) : '');
  const [msg, setMsg] = useState<string | null>(null);
  const shared = store.getKits().filter((k) => k.boardId === kit.boardId).length;
  const last = kit.commands.filter((x) => x.measure).at(-1);
  const busy = kit.commands.some((x) => x.action === 'dose' && isActive(x, now));
  const input = { minHeight: 50, borderRadius: 14, paddingHorizontal: 16, fontSize: 17, textAlign: 'right' as const, writingDirection: 'rtl' as const, color: c.ink, backgroundColor: c.field };
  const save = () => {
    const a = num(ml), b = num(cup);
    if (a === null || a < 50 || a > 20000) return setMsg('נפח המיכל צריך להיות בין 50 ל-20,000 מ״ל.');
    if (b === null || b < 5 || b > 1000) return setMsg('הכמות בכוס צריכה להיות בין 5 ל-1,000 מ״ל.');
    if (store === sim) sim.debug(kit.id, { tankEmpty: false });
    store.setTank(kit.id, { ml: a, mlPerSec: b / MEASURE_SEC, fillMark: totalOpen(kit) });
    setMsg('נשמר. סופרים מעכשיו ממיכל מלא.');
  };
  return (
    <Section title="המיכל">
      {shared > 1 && <T size={15} tone="mute">{`המיכל משותף ל-${shared} צמחים, והחישוב כולל את כולם.`}</T>}
      <T bold>כמה מ״ל נכנסים למיכל?</T>
      <TextInput accessibilityLabel="נפח המיכל במיליליטר" keyboardType="numeric" value={ml} onChangeText={(t) => { setMl(t); setMsg(null); }} placeholder="למשל 1000" placeholderTextColor="#7D887F" style={input} />
      <T bold>{`כמה מ״ל יוצאים ב-${MEASURE_SEC} שניות?`}</T>
      <T size={15} tone="mute">{`מדדו כשהמיכל מלא בערך עד החצי, כי כשהוא מתרוקן הזרם נחלש.${store === sim ? ' בסימולטור יוצאים 100 מ״ל.' : ''}`}</T>
      <Button kind="quiet" label={`לפתוח ${MEASURE_SEC} שנ׳ לתוך כוס`} disabled={busy || !isOnline(kit, now)} onPress={() => store.sendDose(kit.id, 'tank', true)} />
      {last && now - last.issuedAt < 120_000 && <T size={15} tone="mute">{commandStatus(last, now) === 'done' && !last.reason ? 'המדידה הסתיימה. כמה יש בכוס?' : commandText(last, commandStatus(last, now))}</T>}
      <TextInput accessibilityLabel="כמות בכוס במיליליטר" keyboardType="numeric" value={cup} onChangeText={(t) => { setCup(t); setMsg(null); }} placeholder="כמות בכוס" placeholderTextColor="#7D887F" style={input} />
      <Button label="המיכל מלא, לשמור" onPress={save} />
      {msg && <T tone={msg.startsWith('נשמר') ? 'mute' : 'warn'}>{msg}</T>}
      <View style={[s.row]}><T size={14} tone="mute" style={{ flex: 1 }}>בכל מילוי של המיכל חזרו לכאן ולחצו שוב על "המיכל מלא", כדי שהספירה תתחיל מחדש.</T></View>
    </Section>
  );
}
