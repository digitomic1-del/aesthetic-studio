import React, { useEffect, useRef, useState } from 'react';
import { AppState, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as Updates from 'expo-updates';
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

let autoUpdateAttempted = false;

/**
 * Aplica automáticamente una actualización OTA al iniciar (solo producción).
 * Descarga y recarga una sola vez por sesión para evitar bucles.
 */
export async function autoApplyUpdate(): Promise<boolean> {
  if (autoUpdateAttempted) return false;
  autoUpdateAttempted = true;
  if (__DEV__ || !Updates.isEnabled) return false;
  try {
    const r = await Updates.checkForUpdateAsync();
    if (!r.isAvailable) return false;
    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
    return true;
  } catch {
    return false; // sin internet u otro fallo: la app sigue con la versión actual
  }
}

/** Hook que intenta aplicar una OTA al montar y al volver a primer plano. */
export function useAutoUpdate() {
  const checkingRef = useRef(false);
  useEffect(() => {
    let mounted = true;
    const run = async () => {
      if (!mounted || checkingRef.current) return;
      checkingRef.current = true;
      try { await autoApplyUpdate(); } finally { checkingRef.current = false; }
    };
    void run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    return () => { mounted = false; sub.remove(); };
  }, []);
}

export function UpdateBanner() {
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'applying' | 'error'>('idle');

  useEffect(() => {
    let on = true;
    const t = setInterval(async () => {
      if (!on || busy || state === 'applying') return;
      const r = await checkForUpdate();
      if (!on || r !== 'available') return;
      setState('applying');
      setBusy(true);
      try {
        await applyUpdate();
      } catch {
        if (on) { setBusy(false); setState('error'); }
      }
    }, 5 * 60 * 1000);
    return () => { on = false; clearInterval(t); };
  }, [busy, state]);

  if (state !== 'error') return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>No se pudo aplicar la actualización.</Text>
      {busy ? <ActivityIndicator color={C.accent} /> : (
        <TouchableOpacity onPress={async () => { setBusy(true); setState('applying'); try { await applyUpdate(); } catch { setBusy(false); setState('error'); } }} style={{ backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>Reintentar</Text>
        </TouchableOpacity>
      )}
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
  useEffect(() => { checkNativeUpdate().then(setInfo); }, []);
  if (!info) return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, gap: 6 }}>
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>Nueva versión base {info.version} disponible</Text>
      <Text style={{ color: C.sub, fontSize: 12 }}>Las mejoras se aplican automáticamente. Esta versión base se instalará cuando el dispositivo lo permita.</Text>
      {info.notes ? <Text style={{ color: C.sub, fontSize: 12 }}>{info.notes}</Text> : null}
    </View>
  );
}
