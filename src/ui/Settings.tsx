import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { KitView, Plant, PlantKind, Profile } from '../core/types';
import type { City } from '../core/weather';
import { GROUPS } from '../core/groups';
import { PUSH_TEXT, registerPush, removePush, type PushState } from '../push';
import { cloudReady, firebase, leaveDemo, useSession } from '../session';
import { savePlant, sim, store, weather } from '../store';
import { learnDose } from '../core/learn';
import { Button, Choice, s, Section, Stepper, T } from './parts';
import { PlantIcon } from './Scene';
import { useTheme } from './theme';

const KINDS: [PlantKind, string][] = [['basil', 'בזיליקום'], ['monstera', 'מונסטרה'], ['pothos', 'פוטוס'], ['aloe', 'אלוורה']];

export function Settings({ kit, city, onCity, onCalibrate, onIdentify, onAdd }: { kit: KitView; city: City; onCity: (c: City) => void; onCalibrate: () => void; onIdentify: () => void; onAdd: () => void }) {
  const c = useTheme();
  const { plant } = kit;
  const [name, setName] = useState<string | null>(null);
  const save = (p: Partial<Plant>) => savePlant(kit.id, { ...plant, ...p });
  const commit = () => { const n = name?.trim(); if (n) save({ name: n.slice(0, 24) }); setName(null); };
  const input = [x.input, { color: c.ink, backgroundColor: c.field }];
  return (
    <>
            <Section title="הצמח" first>
              <TextInput accessibilityLabel="שם הצמח" value={name ?? plant.name} onChangeText={setName} onBlur={commit} onSubmitEditing={commit} maxLength={24} returnKeyType="done" style={input} />
              <Button kind="quiet" label="לזהות לפי תמונה" onPress={onIdentify} />
              {plant.group && <T tone="mute">{`${GROUPS[plant.group].label}${plant.species ? `, ${plant.species}` : ''}`}</T>}
              <T bold>המראה בהדמיה</T>
              <View style={x.kinds}>
                {KINDS.map(([k, label]) => (
                  <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: k === plant.kind }} onPress={() => save({ kind: k })}
                    style={[x.kind, { borderColor: k === plant.kind ? c.leaf : c.line, backgroundColor: k === plant.kind ? c.band : 'transparent' }]}>
                    <PlantIcon kind={k} /><T size={14} bold={k === plant.kind} style={{ textAlign: 'center' }}>{label}</T>
                  </Pressable>
                ))}
              </View>
              <T size={14} tone="mute">המראה משנה את ההדמיה ואת ההסברים, לא את ספי ההשקיה.</T>
              <Choice<Plant['placement']> value={plant.placement} onChange={(placement) => save({ placement })} options={[['indoor', 'בבית'], ['outdoor', 'בחוץ']]} />
            </Section>
            <ProfileSection kit={kit} />
            <Section title="חיישן הלחות" aside={<T tone={kit.calibration.at ? 'mute' : 'warn'}>{kit.calibration.at ? 'מכויל' : 'לא מכויל'}</T>}>
              <T>הכיול מלמד את החיישן מה יבש ומה רטוב באדמה שלכם. בלעדיו האחוזים הם ניחוש.</T>
              <Button kind="quiet" label={kit.calibration.at ? 'לכייל מחדש' : 'לכייל את החיישן'} onPress={onCalibrate} />
            </Section>
            <CitySection city={city} onCity={onCity} input={input} />
            {store === sim ? <SimSection id={kit.id} name={kit.name} /> : <Account onAdd={onAdd} />}
    </>
  );
}

function ProfileSection({ kit }: { kit: KitView }) {
  const { id, profile } = kit;
  const [p, setP] = useState(profile);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const learned = learnDose(kit.doses, kit.calibration, p);
  const dirty = (Object.keys(p) as (keyof Profile)[]).some((k) => p[k] !== profile[k]);
  const line = (k: keyof Profile, label: string, unit: string, n: number) => (
    <Stepper label={label} value={`${p[k]}${unit}`} n={n} onStep={(d) => { setMsg(null); setP({ ...p, [k]: p[k] + d }); }} />
  );
  return (
    <Section title="השקיה אוטומטית">
      {line('minMoisture', 'להשקות מתחת ללחות', '%', 5)}
      {line('maxMoisture', 'רטוב מדי מעל', '%', 5)}
      {line('doseSec', 'אורך השקיה', ' שנ׳', 1)}
      {learned.ok
        ? <>
          <T size={15} tone="mute">{`לפי ${learned.from} השקיות, כל שנייה מעלה את הלחות ב-${learned.perSec.toFixed(1)}%. ${learned.capped ? 'מנה אחת לא תספיק להגיע לאמצע הטווח, ולכן מומלץ המקסימום.' : `כדי להגיע לאמצע הטווח צריך ${learned.seconds} שניות.`}`}</T>
          {learned.seconds !== p.doseSec && <Button kind="quiet" label={`לבחור ${learned.seconds} שנ׳`} onPress={() => { setMsg(null); setP({ ...p, doseSec: learned.seconds }); }} />}
        </>
        : <T size={15} tone="mute">{learned.why === 'few' ? `אחרי 3 השקיות נמליץ על אורך מדויק. עד עכשיו: ${learned.have}.` : 'ההשקיות האחרונות נתנו תוצאות שונות מאוד, ולכן אין עדיין המלצה. בדקו שהצינור והחיישן לא זזו.'}</T>}
      {dirty && <Button label="שמירה" onPress={() => { const err = store.setProfile(id, p); setMsg({ text: err ?? 'נשמר', bad: !!err }); }} />}
      {msg && <T tone={msg.bad ? 'warn' : 'mute'}>{msg.text}</T>}
    </Section>
  );
}

function CitySection({ city, onCity, input }: { city: City; onCity: (c: City) => void; input: object }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<City[] | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const search = async () => {
    if (q.trim().length < 2) return;
    setState('busy');
    try { setFound(await weather.search(q.trim())); setState('idle'); } catch { setState('error'); }
  };
  return (
    <Section title="מיקום לתחזית" aside={<T tone="mute">{city.name.split(',')[0]}</T>}>
      <TextInput accessibilityLabel="חיפוש עיר" placeholder="חיפוש עיר" placeholderTextColor="#7D887F" value={q} onChangeText={(v) => { setQ(v); setFound(null); }} onSubmitEditing={search} returnKeyType="search" style={input} />
      {q.trim().length >= 2 && !found && <Button kind="quiet" label={state === 'busy' ? 'מחפשים' : 'חיפוש'} disabled={state === 'busy'} onPress={search} />}
      {state === 'error' && <T tone="warn">החיפוש נכשל. בדקו את החיבור ונסו שוב.</T>}
      {found?.length === 0 && <T tone="mute">לא מצאנו עיר בשם הזה.</T>}
      {found?.map((f) => <Button key={`${f.lat},${f.lon}`} kind="quiet" label={f.name} onPress={() => { onCity(f); setQ(''); setFound(null); }} />)}
    </Section>
  );
}

function Account({ onAdd }: { onAdd: () => void }) {
  const session = useSession();
  const [push, setPush] = useState<PushState | null>(null);
  const uid = session.mode === 'live' ? session.store.uid : null;
  useEffect(() => { if (uid) registerPush(firebase().db, uid, false).then(setPush); }, [uid]);
  if (session.mode !== 'live' || !uid) return null;
  return (
    <>
      <Section title="התראות לטלפון" aside={push && <T tone={push === 'on' ? 'mute' : 'warn'}>{push === 'on' ? 'פועלות' : 'כבויות'}</T>}>
        <T>{push ? PUSH_TEXT[push] : 'בודקים'}</T>
        {(push === 'off' || push === 'failed') && <Button kind="quiet" label="להפעיל התראות" onPress={() => registerPush(firebase().db, uid, true).then(setPush)} />}
      </Section>
      <Section title="חשבון">
        <T tone="mute">{session.email}</T>
        <Button kind="quiet" label="לצרף עוד ערכה" onPress={onAdd} />
        <Button kind="quiet" label="להתנתק" onPress={async () => { await removePush(firebase().db, uid); await firebase().signOut(); }} />
      </Section>
    </>
  );
}

/** כלי בדיקה. מופיע רק בסימולטור. */
function SimSection({ id, name }: { id: string; name: string }) {
  const [f, setF] = useState(sim.faults(id));
  const toggle = (k: 'tankEmpty' | 'brokenHose' | 'offline') => { sim.debug(id, { [k]: !f[k] }); setF(sim.faults(id)); };
  return (
    <Section title="סימולטור" aside={<T tone="mute">{name}</T>}>
      <T tone="mute" size={15}>הערכה הזאת מדומה. כאן מריצים זמן קדימה ויוצרים תקלות.</T>
      <Button kind="quiet" label="לדלג 10 דקות" onPress={() => sim.skip(10 * 60_000)} />
      <Button kind="quiet" label="לדלג יום" onPress={() => sim.skip(24 * 3600_000)} />
      <Button kind="quiet" label="לייבש את האדמה" onPress={() => sim.debug(id, { moisture: 12 })} />
      <Button kind="quiet" label={f.tankEmpty ? 'למלא את המיכל' : 'לרוקן את המיכל'} onPress={() => toggle('tankEmpty')} />
      <Button kind="quiet" label={f.offline ? 'לחבר את הערכה' : 'לנתק את הערכה מהרשת'} onPress={() => toggle('offline')} />
      <Button kind="quiet" label={f.brokenHose ? 'לחבר את הצינור' : 'לנתק את הצינור'} onPress={() => toggle('brokenHose')} />
      {cloudReady && <Button label="לצאת מההתנסות" onPress={leaveDemo} />}
    </Section>
  );
}

const x = StyleSheet.create({
  input: { minHeight: 50, borderRadius: 14, paddingHorizontal: 16, fontSize: 17, textAlign: 'right', writingDirection: 'rtl' },
  kinds: { flexDirection: 'row-reverse', gap: 8 },
  kind: { flex: 1, alignItems: 'center', borderWidth: 2, borderRadius: 14, paddingVertical: 8 },
});
