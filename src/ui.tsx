import React, { createContext, ReactNode } from 'react';
import { View, Text, TouchableOpacity, TextInput, Modal, ScrollView, StyleSheet, TextInputProps, Image, StyleProp, ViewStyle, Platform, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { X, Image as ImageIcon } from 'lucide-react-native';
import { C, R } from './theme';
import { photoUri } from './db';

export const DataCtx = createContext<{ tick: number; bump: () => void }>({ tick: 0, bump: () => {} });

export const S = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { paddingHorizontal: 20 },
  h1: { fontSize: 26, fontWeight: '600', color: C.text },
  h2: { fontSize: 18, fontWeight: '600', color: C.text },
  title: { fontSize: 15, fontWeight: '600', color: C.text },
  sub: { fontSize: 13, color: C.sub },
  small: { fontSize: 12, color: C.sub },
  amount: { fontSize: 16, fontWeight: '600', color: C.text },
  big: { fontSize: 30, fontWeight: '700', color: C.text, letterSpacing: -0.5 },
  label: { fontSize: 13, color: C.sub, marginBottom: 6 },
  input: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, minHeight: 44, color: C.text },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: R, padding: 16, marginBottom: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  row: { flexDirection: 'row', alignItems: 'center' },
});

export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 }}>
      <Text style={S.h1}>{title}</Text>
      {right}
    </View>
  );
}

export function Btn({ title, onPress, kind = 'primary', icon, style, disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; icon?: ReactNode; style?: StyleProp<ViewStyle>; disabled?: boolean }) {
  const bg = kind === 'primary' ? C.accentDark : C.card;
  const color = kind === 'primary' ? '#fff' : kind === 'danger' ? C.danger : C.text;
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      disabled={disabled}
      style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, paddingVertical: 13, paddingHorizontal: 18, borderRadius: 14, backgroundColor: bg, borderWidth: kind === 'primary' ? 0 : 1, borderColor: kind === 'danger' ? C.danger : C.border, shadowColor: kind === 'primary' ? C.accent : '#000', shadowOpacity: kind === 'primary' ? 0.24 : 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2, opacity: disabled ? 0.55 : 1 }, style]}
    >
      {icon}
      <Text style={{ color, fontWeight: '600', fontSize: 15 }}>{title}</Text>
    </TouchableOpacity>
  );
}

export function Field({ label, ...p }: { label: string } & TextInputProps) {
  const value = p.value === null || p.value === undefined ? '' : String(p.value);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={S.label}>{label}</Text>
      <TextInput placeholderTextColor={C.sub} {...p} value={value} style={[S.input, p.multiline ? { minHeight: 84, textAlignVertical: 'top' } : null, p.style]} />
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{ paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: active ? C.accentDark : C.border, backgroundColor: active ? C.accentDark : C.card, marginRight: 8, marginBottom: 8 }}
    >
      <Text style={{ color: active ? '#fff' : C.text, fontSize: 14 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Sheet({ visible, title, onClose, children, footer }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const { width } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && width >= 768;
  return (
    <Modal visible={visible} transparent animationType={isDesktopWeb ? 'fade' : 'slide'} onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: isDesktopWeb ? 'center' : 'flex-end', padding: isDesktopWeb ? 24 : 0 }} edges={isDesktopWeb ? ['top', 'bottom'] : ['bottom']}>
          <View style={{ width: '100%', maxWidth: isDesktopWeb ? 980 : undefined, alignSelf: 'center', maxHeight: isDesktopWeb ? '92%' : '92%', backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderBottomLeftRadius: isDesktopWeb ? 24 : 0, borderBottomRightRadius: isDesktopWeb ? 24 : 0, borderWidth: 1, borderColor: C.border, overflow: 'hidden' }}>
            <View style={{ width: 40, height: 4, backgroundColor: C.border, borderRadius: 2, alignSelf: 'center', marginTop: 10, opacity: isDesktopWeb ? 0 : 1 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, paddingBottom: 8, paddingTop: isDesktopWeb ? 20 : 10 }}>
              <Text style={S.h2}>{title}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
                <X size={24} strokeWidth={1.6} color={C.text} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 24 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
            {footer ? <View style={{ padding: 16, paddingBottom: isDesktopWeb ? 16 : 12, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card }}>{footer}</View> : null}
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

export function Photo({ name, size, style }: { name: string | null; size: number; style?: StyleProp<ViewStyle> }) {
  const uri = name ? photoUri(name) : '';
  if (uri) {
    return <Image source={{ uri }} style={[{ width: size, height: size, borderRadius: 12, backgroundColor: C.border }, style as object]} />;
  }
  return (
    <View style={[{ width: size, height: size, borderRadius: 12, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }, style]}>
      <ImageIcon size={size / 3} strokeWidth={1.4} color={C.sub} />
    </View>
  );
}

export function pickDateTime(value: Date, cb: (d: Date) => void) {
  try {
    const initial = value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
    DateTimePickerAndroid.open({
      value: initial,
      mode: 'date',
      onChange: (e, d) => {
        if (e.type !== 'set' || !d) return;
        DateTimePickerAndroid.open({
          value: d,
          mode: 'time',
          is24Hour: true,
          onChange: (e2, d2) => {
            if (e2.type === 'set' && d2) cb(d2);
          },
        });
      },
    });
  } catch (err) {
    console.warn('[ui] DateTimePicker fecha/hora no disponible en esta plataforma:', err instanceof Error ? err.message : String(err));
  }
}

export function pickDate(value: Date, cb: (d: Date) => void) {
  try {
    const initial = value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
    DateTimePickerAndroid.open({
      value: initial,
      mode: 'date',
      onChange: (e, d) => {
        if (e.type === 'set' && d) cb(d);
      },
    });
  } catch (err) {
    console.warn('[ui] DateTimePicker fecha no disponible en esta plataforma:', err instanceof Error ? err.message : String(err));
  }
}



