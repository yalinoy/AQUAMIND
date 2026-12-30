import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { GROUP_IDS, GROUPS, type Identification } from '../core/groups';
import type { GroupId, KitView } from '../core/types';
import { identifyPhoto, isSample, takePhoto } from '../identify';
import { savePlant, store } from '../store';
import { Field } from './Field';
import { Button, Section, T } from './parts';
import { useTheme } from './theme';

const SURE = { high: 'זיהוי בטוח', medium: 'כנראה, כדאי לוודא', low: 'לא בטוח. בדקו לפני שמירה' };
/** ה-AI רק מציע. שום דבר לא נשמר לפני אישור, והספים מגיעים מטבלה קבועה. */
export function Identify({ kit, onDone }: { kit: KitView; onDone: () => void }) {
  const c = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Identification | null>(null);
  const [name, setName] = useState(kit.plant.name);
  const [group, setGroup] = useState<GroupId | null>(kit.plant.group ?? null);
  const turn = useRef(0);

  const shoot = async (from: 'camera' | 'library') => {
    setError(null);
    const shot = await takePhoto(from);
    if (!shot) return;
    if ('error' in shot) return setError(shot.error);
    const mine = ++turn.current;
    setUri(shot.uri); setFound(null); setBusy(true);
    const r = await identifyPhoto(shot.uri);
    if (mine !== turn.current) return;
    setBusy(false);
    if ('error' in r) return setError(r.error);
    if (!r.found) return setError('לא מצאנו צמח בתמונה. צלמו מקרוב ובאור טוב, או בחרו קבוצה ידנית.');
    setFound(r); setName(r.name); setGroup(r.group);
  };
  const save = () => {
    if (!group || !name.trim()) return;
    const g = GROUPS[group];
    savePlant(kit.id, { ...kit.plant, name: name.trim().slice(0, 24), kind: g.kind, group, species: found?.species });
    const err = store.setProfile(kit.id, g.profile);
    if (err) return setError(err);
    onDone();
  };
  return (
    <>
      <Section first title="צלמו את הצמח">
        {uri && <Image source={{ uri }} accessibilityLabel="התמונה שצילמתם" style={x.photo} resizeMode="cover" />}
        {busy && <View style={x.busy}><ActivityIndicator color={c.leaf} /><T accessibilityLiveRegion="polite">מזהים את הצמח</T></View>}
        {found && <View style={{ gap: 2 }}><T size={24} bold>{found.name}</T><T tone="mute">{found.species}</T><T tone={found.confidence === 'high' ? 'leaf' : 'warn'}>{SURE[found.confidence]}</T>{isSample() && <T size={14} tone="mute">זו תשובה לדוגמה. הזיהוי האמיתי עובד כשמחוברים לחשבון.</T>}</View>}
        {error && <T tone="warn" accessibilityLiveRegion="polite">{error}</T>}
        {Platform.OS !== 'web' && <Button kind={uri ? 'quiet' : 'primary'} label={uri ? 'לצלם שוב' : 'לצלם'} disabled={busy} onPress={() => shoot('camera')} />}
        <Button kind="quiet" label="לבחור מהגלריה" disabled={busy} onPress={() => shoot('library')} />
        <T size={14} tone="mute">התמונה נשלחת לשירות AI לצורך הזיהוי, ואנחנו לא שומרים אותה.</T>
      </Section>
      <Section title="איזה צמח זה?">
        <Field accessibilityLabel="שם הצמח" value={name} onChangeText={setName} maxLength={24} returnKeyType="done" />
        <View style={{ gap: 8 }} accessibilityRole="radiogroup">
          {GROUP_IDS.map((id) => {
            const on = id === group, g = GROUPS[id];
            return (
              <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setGroup(id)} style={[x.group, { borderColor: on ? c.leaf : c.line, backgroundColor: on ? c.band : 'transparent' }]}>
                <T bold>{g.label}</T><T size={15} tone="mute">{g.hint}</T>
              </Pressable>
            );
          })}
        </View>
        {group && <T>{`נשקה כשהלחות תרד מתחת ל-${GROUPS[group].profile.minMoisture}%, ${GROUPS[group].profile.doseSec} שניות בכל פעם. אפשר לשנות אחר כך.`}</T>}
        <Button label="לשמור" disabled={!group || !name.trim() || busy} onPress={save} />
      </Section>
    </>
  );
}
const x = StyleSheet.create({
  photo: { width: '100%', height: 220, borderRadius: 18 },
  busy: { flexDirection: 'row-reverse', gap: 10, alignItems: 'center' },
  group: { borderWidth: 2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 },
});
