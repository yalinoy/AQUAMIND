import { StyleSheet, TextInput, type TextInputProps } from 'react-native';
import { useTheme } from './theme';

/** ltr למייל, לסיסמה ולקוד: נכתבים משמאל לימין גם במסך עברי. */
export function Field({ ltr, style, ...p }: TextInputProps & { ltr?: boolean }) {
  const c = useTheme();
  return <TextInput placeholderTextColor={c.mute} {...p} style={[f.input, { color: c.ink, backgroundColor: c.field }, ltr && f.ltr, style]} />;
}
const f = StyleSheet.create({
  input: { minHeight: 52, borderRadius: 14, paddingHorizontal: 16, fontSize: 17, textAlign: 'right', writingDirection: 'rtl' },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
});
