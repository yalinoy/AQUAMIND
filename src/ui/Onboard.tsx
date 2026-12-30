import { useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { claimBoard } from '../cloud/CloudStore';
import { enterDemo, firebase } from '../session';
import { Field } from './Field';
import { Button, T } from './parts';
import { PlantIcon } from './Scene';
import { GUTTER, useTheme } from './theme';

function Page({ title, children }: { title: string; children: ReactNode }) {
  const c = useTheme(), inset = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: c.wall }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ paddingTop: inset.top + 24, alignItems: 'center' }}><PlantIcon kind="monstera" size={150} /></View>
        <View style={[o.card, { backgroundColor: c.bg, paddingBottom: inset.bottom + 32 }]}>
          <T size={34} bold accessibilityRole="header">{title}</T>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const Link = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 44, justifyContent: 'center' }}><T bold tone="leaf" style={{ textAlign: 'center' }}>{label}</T></Pressable>
);

export function Loading() {
  const c = useTheme();
  return <View style={{ flex: 1, backgroundColor: c.wall, justifyContent: 'center' }}><ActivityIndicator accessibilityLabel="טוענים" size="large" color={c.onWall} /></View>;
}

export function SignIn() {
  const [create, setCreate] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const ready = email.includes('@') && password.length >= 6 && !busy;
  const go = async () => {
    if (!ready) return;
    setBusy(true); setMsg(null);
    const err = await (create ? firebase().signUp : firebase().signIn)(email, password);
    setBusy(false);
    if (err) setMsg({ text: err, bad: true });
  };
  const reset = async () => {
    if (!email.includes('@')) return setMsg({ text: 'כתבו את המייל, ונשלח אליו קישור.', bad: true });
    const err = await firebase().resetPassword(email);
    setMsg(err ? { text: err, bad: true } : { text: 'אם יש חשבון עם המייל הזה, שלחנו אליו קישור לסיסמה חדשה.', bad: false });
  };
  return (
    <Page title={create ? 'חשבון חדש' : 'ברוכים הבאים'}>
      <T tone="mute" size={17}>{create ? 'החשבון שומר את הצמחים שלכם, ורק אתם יכולים להשקות אותם.' : 'התחברו כדי לראות את הצמחים ולהשקות מכל מקום.'}</T>
      <Field ltr accessibilityLabel="מייל" placeholder="name@example.com" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email" />
      <Field ltr accessibilityLabel="סיסמה" placeholder={create ? 'סיסמה, 6 תווים לפחות' : 'סיסמה'} value={password} onChangeText={setPassword} secureTextEntry textContentType={create ? 'newPassword' : 'password'} autoComplete={create ? 'new-password' : 'current-password'} onSubmitEditing={go} returnKeyType="go" />
      {msg && <T tone={msg.bad ? 'warn' : 'mute'} accessibilityLiveRegion="polite">{msg.text}</T>}
      <Button label={busy ? 'רגע' : create ? 'ליצור חשבון' : 'להתחבר'} disabled={!ready} onPress={go} />
      <Link label={create ? 'כבר יש לי חשבון' : 'אין לי חשבון עדיין'} onPress={() => { setCreate(!create); setMsg(null); }} />
      {!create && <Link label="שכחתי סיסמה" onPress={reset} />}
      <Link label="להתנסות בלי ערכה" onPress={enterDemo} />
    </Page>
  );
}

/** קוד מהמדבקה שעל הבקר. מופיע גם במסך ראשון וגם מתוך ההגדרות. */
export function AddBoardForm({ uid, onDone }: { uid: string; onDone?: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setError(null);
    const err = await claimBoard(firebase().db, uid, code);
    setBusy(false);
    if (err) setError(err); else onDone?.();
  };
  return (
    <>
      <T tone="mute" size={17}>כתבו את הקוד בן 8 התווים שמודבק על הבקר.</T>
      <Field ltr accessibilityLabel="קוד הערכה" placeholder="AB12-CD34" value={code} onChangeText={(v) => { setCode(v); setError(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={12} style={{ fontSize: 22, letterSpacing: 2 }} onSubmitEditing={go} />
      {error && <T tone="warn" accessibilityLiveRegion="polite">{error}</T>}
      <Button label={busy ? 'מחפשים' : 'לצרף'} disabled={busy || code.replace(/[^a-z0-9]/gi, '').length < 8} onPress={go} />
    </>
  );
}
export const AddBoard = ({ uid }: { uid: string }) => (
  <Page title="מצרפים ערכה"><AddBoardForm uid={uid} /><Link label="להתנתק מהחשבון" onPress={() => firebase().signOut()} /></Page>
);
export const Waiting = () => (
  <Page title="מחכים לבקר">
    <T size={17}>הערכה צורפה, אבל הבקר עוד לא שלח מדידה.</T>
    <T size={17} tone="mute">חברו אותו לחשמל וודאו שהוא בטווח של ה-Wi-Fi שהוגדר לו. המסך יתחלף לבד תוך כחצי דקה.</T>
    <Link label="להתנתק מהחשבון" onPress={() => firebase().signOut()} />
  </Page>
);
const o = StyleSheet.create({ card: { flex: 1, padding: GUTTER, paddingTop: 28, gap: 14, borderTopLeftRadius: 28, borderTopRightRadius: 28 } });
