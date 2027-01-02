import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, View, Text, TouchableOpacity, ActivityIndicator, Linking } from 'react-native';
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
    return 'error';
  }
}

export async function applyUpdate() {
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}

let autoUpdateAttempted = false;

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
    return false;
  }
}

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
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void run(); });
    let reg: ServiceWorkerRegistration | null = null;
    const onController = () => { void onController; };
    const checkSw = async () => {
      if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
      try {
        reg = await navigator.serviceWorker.getRegistration() || null;
        await reg?.update?.();
        navigator.serviceWorker.addEventListener('controllerchange', onController);
      } catch {}
    };
    void checkSw();
    const webTimer = Platform.OS === 'web' ? setInterval(() => { void reg?.update?.().catch(() => {}); }, 60000) : null;
    return () => {
      mounted = false;
      sub.remove();
      if (webTimer) clearInterval(webTimer);
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
      }
    };
  }, []);
}

export function UpdateBanner() {
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'applying' | 'error'>('idle');
  const [webReady, setWebReady] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onController = () => setWebReady(true);
    navigator.serviceWorker.addEventListener('controllerchange', onController);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onController);
  }, []);

  useEffect(() => {
    let on = true;
    const t = setInterval(async () => {
      if (!on || busy || state === 'applying') return;
      const r = await checkForUpdate();
      if (!on || r !== 'available') return;
      setState('applying');
      setBusy(true);
      try { await applyUpdate(); } catch { if (on) { setBusy(false); setState('error'); } }
    }, 5 * 60 * 1000);
    return () => { on = false; clearInterval(t); };
  }, [busy, state]);

  if (webReady) {
    return (
      <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>Hay una actualizaciÃ³n web lista.</Text>
        <TouchableOpacity onPress={() => { if (typeof window !== 'undefined') window.location.reload(); }} style={{ backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>Actualizar</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (state !== 'error') return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>No se pudo aplicar la actualizaciÃ³n.</Text>
      {busy ? <ActivityIndicator color={C.accent} /> : (
        <TouchableOpacity onPress={async () => { setBusy(true); setState('applying'); try { await applyUpdate(); } catch { setBusy(false); setState('error'); } }} style={{ backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>Reintentar</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export interface NativeUpdate { version: string; apkUrl: string; notes?: string; mandatory?: boolean }

function cmpVersion(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export async function checkNativeUpdate(): Promise<NativeUpdate | null> {
  if (__DEV__) return null;
  try {
    const res = await fetch(`${SITE_URL}/version.json?t=${Date.now()}`);
    if (!res.ok) return null;
    const m = await res.json();
    if (!m || typeof m.version !== 'string' || typeof m.apkUrl !== 'string') return null;
    const current = Updates.runtimeVersion ?? '0.0.0';
    if (cmpVersion(m.version, current) <= 0) return null;
    return { version: m.version, apkUrl: m.apkUrl, notes: typeof m.notes === 'string' ? m.notes : undefined, mandatory: Boolean(m.mandatory) };
  } catch {
    return null;
  }
}

export function NativeUpdateBanner() {
  const [info, setInfo] = useState<NativeUpdate | null>(null);
  useEffect(() => { checkNativeUpdate().then(setInfo); }, []);
  if (!info) return null;
  // En Web/PWA la actualización es por navegador/SW, no por APK Android.
  if (Platform.OS === 'web') return null;
  if (info.mandatory) {
    return (
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999, backgroundColor: C.bg, padding: 28, justifyContent: 'center', gap: 12 }}>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>ActualizaciÃ³n obligatoria</Text>
        <Text style={{ color: C.sub, fontSize: 14 }}>La versiÃ³n {info.version} es requerida para seguir usando la app.</Text>
        {info.notes ? <Text style={{ color: C.sub, fontSize: 12 }}>{info.notes}</Text> : null}
        <TouchableOpacity onPress={() => void Linking.openURL(info.apkUrl)} style={{ backgroundColor: C.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, alignSelf: 'stretch' }}>
          <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>Descargar e instalar</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 14, borderRadius: R, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, gap: 6 }}>
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>Nueva versiÃ³n base {info.version} disponible</Text>
      <Text style={{ color: C.sub, fontSize: 12 }}>Las mejoras se aplican automÃ¡ticamente. Esta versiÃ³n base se instalarÃ¡ cuando el dispositivo lo permita.</Text>
      {info.notes ? <Text style={{ color: C.sub, fontSize: 12 }}>{info.notes}</Text> : null}
    </View>
  );
}

