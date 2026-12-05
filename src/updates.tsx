import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as Updates from 'expo-updates';
import { Linking } from 'react-native';
import { C, R } from './theme';
import { SITE_URL } from './config';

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

export interface NativeUpdate { version: string; apkUrl: string; notes?: string }

function cmpVersion(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Consulta version.json y avisa cuando hay un APK (versión nativa) más nuevo. */
export async function checkNativeUpdate(): Promise<NativeUpdate | null> {
  if (__DEV__) return null;
  try {
    const res = await fetch(`${SITE_URL}/version.json?t=${Date.now()}`);
    if (!res.ok) return null;
    const m = await res.json();
    if (!m || typeof m.version !== 'string' || typeof m.apkUrl !== 'string') return null;
    const current = Updates.runtimeVersion ?? '0.0.0';
    if (cmpVersion(m.version, current) <= 0) return null;
    return { version: m.version, apkUrl: m.apkUrl, notes: typeof m.notes === 'string' ? m.notes : undefined };
  } catch {
    return null;
  }
}

export function NativeUpdateBanner() {
  const [info, setInfo] = useState<NativeUpdate | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { checkNativeUpdate().then(setInfo); }, []);
  if (!info || hidden) return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, gap: 10 }}>
      <View>
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>Nueva versión {info.version}</Text>
        {info.notes ? <Text style={{ color: C.sub, fontSize: 12, marginTop: 2 }}>{info.notes}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity onPress={() => setHidden(true)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border }}>
          <Text style={{ color: C.text, fontWeight: '600' }}>Después</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => Linking.openURL(info.apkUrl).catch(() => {})} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, backgroundColor: C.accent }}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>Descargar</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
