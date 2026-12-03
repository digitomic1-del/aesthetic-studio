import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as Updates from 'expo-updates';
import { C, R } from './theme';

export type CheckResult = 'dev' | 'none' | 'available' | 'error';

export async function checkForUpdate(): Promise<CheckResult> {
  if (__DEV__ || !Updates.isEnabled) return 'dev';
  try {
    const r = await Updates.checkForUpdateAsync();
    return r.isAvailable ? 'available' : 'none';
  } catch {
    return 'error'; // sin internet u otro fallo: la app sigue funcionando offline
  }
}

export async function applyUpdate() {
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}

export function UpdateBanner() {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    checkForUpdate().then((r) => setAvailable(r === 'available'));
  }, []);

  if (!available) return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>Hay una nueva actualización disponible</Text>
      <TouchableOpacity
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          try { await applyUpdate(); } catch { setBusy(false); }
        }}
        style={{ backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 }}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '600' }}>Actualizar ahora</Text>}
      </TouchableOpacity>
    </View>
  );
}
