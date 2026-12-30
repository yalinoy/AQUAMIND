import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { s, T } from './parts';
import { GUTTER, useTheme } from './theme';

/** חלון אחד לכל המסכים המשניים. התוכן מתחלף בתוכו, כי באייפון חלון מעל חלון נתקע. */
export function Sheet({ title, action, onClose, visible, children, scrollKey }: { title: string; action: string; onClose: () => void; visible: boolean; children: ReactNode; scrollKey?: string }) {
  const c = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: c.bg, direction: 'ltr' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' }}>
          <View style={[s.row, { paddingHorizontal: GUTTER, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }]}>
            <T size={21} bold accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</T>
            <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}><T bold tone="leaf" size={17}>{action}</T></Pressable>
          </View>
          <ScrollView key={scrollKey} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 48 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
