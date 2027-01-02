import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { View, Text, Modal, Platform, Alert, AppState, ActivityIndicator, ScrollView, KeyboardAvoidingView, StyleProp, ViewStyle } from 'react-native';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Lock, ShieldCheck, Sparkles } from 'lucide-react-native';
import { supabase, cloudConfigured } from './cloud';
import { AuthCtx } from './auth';
import { C } from './theme';
import { S, Btn, Field } from './ui';
import { fetchActivePlans, createMembershipCheckout, planPeriodLabel, MembershipPlan } from './membership';
import { PLAN_LIMIT_TITLES, getPlanLimitDesc } from './components/PlanLimitModal';
import { money } from './utils';
import { createRealtimeChannel } from './realtime';

export type ReceptionMode = 'owner' | 'reception';

export interface PlanFeaturesValue {
  loading: boolean;
  planCode: string;
  planName: string;
  planPrice: number;
  maxStaff: number;
  maxDevices: number;
  staffRolesSwitch: boolean;
  staffRolesEnabled: boolean;
  onlineBookingEnabled: boolean;
  advancedReports: boolean;
  adFree: boolean;
  technicalSheetsEnabled: boolean;
  digitalConsentsEnabled: boolean;
  giftCardsEnabled: boolean;
  sessionPackagesEnabled: boolean;
  stockAlertsEnabled: boolean;
  aiAssistantEnabled: boolean;
  referralsEnabled: boolean;
  mode: ReceptionMode;
  isReception: boolean;
  hasOwnerPin: boolean;
  refresh: () => Promise<void>;
  enterReception: () => void;
  requestExitReception: () => void;
  openPinDialog: (kind: 'create' | 'change') => void;
  saveOwnerPin: (currentPin: string, newPin: string) => Promise<{ ok: boolean; message?: string }>;
  verifyOwnerPin: (pin: string) => Promise<boolean>;
  clearReceptionOnSignOut: () => Promise<void>;
  openUpgrade: (resource: string) => void;
  closeUpgrade: () => void;
}

const DEFAULT_VALUE: PlanFeaturesValue = {
  loading: false,
  planCode: '',
  planName: '',
  planPrice: 0,
  maxStaff: 1,
  maxDevices: 1,
  staffRolesSwitch: false,
  staffRolesEnabled: false,
  onlineBookingEnabled: false,
  advancedReports: false,
  adFree: false,
  technicalSheetsEnabled: true,
  digitalConsentsEnabled: false,
  giftCardsEnabled: false,
  sessionPackagesEnabled: false,
  stockAlertsEnabled: false,
  aiAssistantEnabled: false,
  referralsEnabled: true,
  mode: 'owner',
  isReception: false,
  hasOwnerPin: false,
  refresh: async () => {},
  enterReception: () => {},
  requestExitReception: () => {},
  openPinDialog: () => {},
  saveOwnerPin: async () => ({ ok: false, message: 'Proveedor de permisos no disponible.' }),
  verifyOwnerPin: async () => false,
  clearReceptionOnSignOut: async () => {},
  openUpgrade: () => {},
  closeUpgrade: () => {},
};

const PlanFeaturesCtx = createContext<PlanFeaturesValue>(DEFAULT_VALUE);

export function usePlanFeatures(): PlanFeaturesValue {
  return useContext(PlanFeaturesCtx);
}

export function showMsg(title: string, message?: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(message ? `${title}\n\n${message}` : title);
  } else {
    Alert.alert(title, message);
  }
}

const modeKey = (uid: string) => `@aesthetic_reception_mode_${uid}`;
const cacheKey = (uid: string) => `@aesthetic_entitlements_${uid}`;

function mapPinError(code: string | undefined, fallback: string | undefined): string {
  if (fallback) return fallback;
  if (code === 'invalid_pin_format') return 'El PIN debe tener entre 4 y 6 dígitos numéricos.';
  if (code === 'pin_locked') return 'Demasiados intentos fallidos. Esperá 30 segundos y volvé a intentar.';
  if (code === 'wrong_current_pin') return 'El PIN actual ingresado no es correcto.';
  if (code === 'unauthorized') return 'Tu sesión no está activa. Ingresá de nuevo.';
  return 'No se pudo completar la operación con el PIN.';
}

function UpgradeDialog({ resource, onClose }: { resource: string | null; onClose: () => void }) {
  const { planCode } = usePlanFeatures();
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loadedFor, setLoadedFor] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const loading = !!resource && loadedFor !== `${resource}:${reloadTick}`;

  useEffect(() => {
    if (!resource) return;
    let alive = true;
    fetchActivePlans()
      .then((rows) => { if (alive) { setPlans(rows); setLoadError(''); } })
      .catch((e: any) => { if (alive) setLoadError(e?.message || 'No se pudieron cargar los planes.'); })
      .finally(() => { if (alive) setLoadedFor(`${resource}:${reloadTick}`); });
    return () => { alive = false; };
  }, [resource, reloadTick]);

  const pay = async (type: 'one_time' | 'recurring', p: MembershipPlan) => {
    const key = `${type}:${p.code}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await createMembershipCheckout(type, p.code);
    } catch (e: any) {
      showMsg('No se pudo iniciar el pago', e?.message || 'Revisá tu conexión e intentá de nuevo.');
    } finally {
      setBusyKey('');
    }
  };

  const featuresOf = (p: MembershipPlan): string[] => {
    const out: string[] = [];
    if (p.online_booking_enabled) out.push('Turnos online');
    if (p.staff_roles_enabled || (p.max_staff || 1) > 1) out.push(`Equipo (${p.max_staff || 1} prof.) y Recepción`);
    if (p.technical_sheets_enabled) out.push('Ficha técnica');
    if (p.digital_consents_enabled) out.push('Consentimientos');
    if (p.gift_cards_enabled) out.push('Gift Cards');
    if (p.session_packages_enabled) out.push('Paquetes');
    if (p.stock_alerts_enabled) out.push('Alertas de stock');
    if (p.ai_assistant_enabled) out.push('Asistente IA');
    if (p.advanced_reports) out.push('Reportes avanzados');
    if (p.ad_free) out.push('Sin publicidad');
    return out;
  };

  return (
    <Modal transparent visible={!!resource} animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 20 }}>
        <View style={[S.card, { maxHeight: '90%', paddingBottom: 12 }]}>
          <View style={[S.row, { gap: 10, marginBottom: 8 }]}>
            <Sparkles size={22} color={C.accent} />
            <Text style={[S.title, { fontSize: 17, flex: 1 }]}>{PLAN_LIMIT_TITLES[resource || ''] || 'Mejorá tu plan'}</Text>
          </View>
          <Text style={[S.sub, { lineHeight: 19, marginBottom: 12 }]}>{getPlanLimitDesc(resource || '', 0)}</Text>
          {loading ? (
            <View style={{ paddingVertical: 28, alignItems: 'center' }}>
              <ActivityIndicator color={C.accent} />
              <Text style={[S.small, { marginTop: 8 }]}>Cargando planes disponibles...</Text>
            </View>
          ) : loadError ? (
            <View style={{ paddingVertical: 12 }}>
              <Text style={[S.sub, { marginBottom: 10 }]}>{loadError}</Text>
              <Btn kind="ghost" title="Reintentar" onPress={() => setReloadTick((t) => t + 1)} />
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 4 }}>
              {plans.length === 0 ? <Text style={S.sub}>No hay planes activos disponibles en este momento.</Text> : null}
              {plans.map((p) => {
                const current = p.code === planCode;
                return (
                  <View key={p.id} style={[S.card, { borderWidth: current ? 2 : 1, borderColor: current ? C.accent : C.border }]}>
                    <View style={[S.row, { justifyContent: 'space-between', gap: 8 }]}>
                      <Text style={S.title}>{p.name}{current ? ' (actual)' : ''}</Text>
                      <Text style={S.amount}>{money(p.price)}</Text>
                    </View>
                    <Text style={[S.small, { marginTop: 2 }]}>{planPeriodLabel(p)} · hasta {p.max_staff || 1} profesionales · {p.max_devices} dispositivo{p.max_devices === 1 ? '' : 's'}</Text>
                    <Text style={[S.small, { marginTop: 6, color: C.text }]}>{featuresOf(p).join(' · ') || 'Plan base'}</Text>
                    {!current ? (
                      <View style={{ marginTop: 10, gap: 8 }}>
                        <Btn title={busyKey === `one_time:${p.code}` ? 'Abriendo pago...' : `Pagar ${money(p.price)} (${planPeriodLabel(p)})`} onPress={() => void pay('one_time', p)} disabled={!!busyKey} />
                        <Btn kind="ghost" title={busyKey === `recurring:${p.code}` ? 'Abriendo débito automático...' : 'Suscribirme con débito automático'} onPress={() => void pay('recurring', p)} disabled={!!busyKey} />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          )}
          <Btn kind="ghost" title="Ahora no" onPress={onClose} style={{ marginTop: 8 }} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ModuleGateCard({ resource, title, description, style }: { resource: string; title?: string; description?: string; style?: StyleProp<ViewStyle> }) {
  const { openUpgrade, planName } = usePlanFeatures();
  return (
    <View style={[S.card, { marginHorizontal: 20, marginTop: 10, borderColor: C.accent }, style]}>
      <View style={[S.row, { gap: 8, marginBottom: 8 }]}>
        <Lock size={18} color={C.accent} />
        <Text style={[S.title, { flex: 1 }]}>{title || PLAN_LIMIT_TITLES[resource] || 'Módulo no incluido'}</Text>
      </View>
      <Text style={[S.sub, { lineHeight: 19 }]}>{description || getPlanLimitDesc(resource, 0)}</Text>
      {planName ? <Text style={[S.small, { marginTop: 8 }]}>Plan actual: {planName}</Text> : null}
      <Btn title="Ver planes y desbloquear" onPress={() => openUpgrade(resource)} style={{ marginTop: 14 }} />
    </View>
  );
}

export function PlanFeaturesProvider({ children }: { children: ReactNode }) {
  const auth = useContext(AuthCtx);
  const userId = auth.profile?.id || auth.session?.user?.id || null;
  const lastUserRef = useRef<string | null>(userId);
  const pendingEnterRef = useRef(false);

  const [rawState, setRawState] = useState<{ uid: string | null; data: Record<string, any> }>({ uid: null, data: {} });
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const raw: Record<string, any> = useMemo(() => (userId && rawState.uid === userId ? rawState.data : {}), [userId, rawState]);
  const loading = !!userId && cloudConfigured && loadedUid !== userId;
  const [storedMode, setStoredMode] = useState<ReceptionMode>('owner');
  const [pinDialog, setPinDialog] = useState<null | 'create' | 'change' | 'exit'>(null);
  const [pinCurrent, setPinCurrent] = useState('');
  const [pinNext, setPinNext] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState('');
  const [upgradeResource, setUpgradeResource] = useState<string | null>(null);

  useEffect(() => {
    lastUserRef.current = userId;
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!userId || !cloudConfigured) return;
    try {
      const { data, error } = await supabase.rpc('get_my_plan_entitlements');
      if (!error && data && typeof data === 'object' && (data as any).ok !== false) {
        setRawState({ uid: userId, data: data as Record<string, any> });
        AsyncStorage.setItem(cacheKey(userId), JSON.stringify(data)).catch(() => {});
      }
    } catch {
    } finally {
      setLoadedUid(userId);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    (async () => {
      try {
        const [cached, savedMode] = await Promise.all([
          AsyncStorage.getItem(cacheKey(userId)),
          AsyncStorage.getItem(modeKey(userId)),
        ]);
        if (!alive) return;
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === 'object') setRawState((prev) => (prev.uid === userId ? prev : { uid: userId, data: parsed }));
        }
        setStoredMode(savedMode === 'reception' ? 'reception' : 'owner');
      } catch {}
      if (alive) await refresh();
    })();
    return () => { alive = false; };
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId || !cloudConfigured) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void refresh().catch((err) => console.warn('[entitlements] refresh realtime falló:', err instanceof Error ? err.message : String(err))); }, 350);
    };
    const offPlans = createRealtimeChannel(`entitlements-plans-${userId}`, (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'app_plans' }, scheduleRefresh)
    );
    const offMem = createRealtimeChannel(`entitlements-membership-${userId}`, (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'app_memberships', filter: `user_id=eq.${userId}` }, scheduleRefresh)
    );
    const appSub = AppState.addEventListener('change', (s) => { if (s === 'active') void refresh().catch((err) => console.warn('[entitlements] refresh app active falló:', err instanceof Error ? err.message : String(err))); });
    const poll = setInterval(() => { void refresh().catch((err) => console.warn('[entitlements] refresh poll falló:', err instanceof Error ? err.message : String(err))); }, 60000);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      try { appSub.remove(); } catch {}
      try { offPlans?.(); } catch (err) { console.warn('[entitlements] cleanup plans realtime falló:', err instanceof Error ? err.message : String(err)); }
      try { offMem?.(); } catch (err) { console.warn('[entitlements] cleanup membership realtime falló:', err instanceof Error ? err.message : String(err)); }
    };
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    const revalidate = () => { void refresh().catch(() => {}); };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search || '');
      if (p.get('mp_status') || p.get('status')) revalidate();
      const onOnline = () => revalidate();
      const onVisible = () => { if (document.visibilityState === 'visible') revalidate(); };
      window.addEventListener('online', onOnline);
      window.addEventListener('focus', onOnline);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('focus', onOnline);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }
    let sub: { remove: () => void } | null = null;
    const onUrl = (url: string | null) => {
      if (!url) return;
      if (url.includes('payment-return') || url.includes('mp_status=') || url.includes('status=')) revalidate();
    };
    void Linking.getInitialURL().then(onUrl).catch(() => {});
    sub = Linking.addEventListener('url', (ev) => onUrl(ev?.url || null));
    return () => { try { sub?.remove(); } catch {} };
  }, [userId, refresh]);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        const prevUid = lastUserRef.current;
        setStoredMode('owner');
        setRawState({ uid: null, data: {} });
        if (prevUid) AsyncStorage.removeItem(modeKey(prevUid)).catch(() => {});
      }
    });
    return () => { sub.subscription.unsubscribe(); };
  }, []);

  const applyMode = useCallback((next: ReceptionMode) => {
    setStoredMode(next);
    if (userId) AsyncStorage.setItem(modeKey(userId), next).catch(() => {});
  }, [userId]);

  const clearReceptionOnSignOut = useCallback(async () => {
    applyMode('owner');
    if (userId) await AsyncStorage.removeItem(modeKey(userId)).catch(() => {});
  }, [applyMode, userId]);

  const maxStaff = Math.max(1, Number(raw.max_staff ?? 1));
  const staffRolesSwitch = Boolean(raw.staff_roles_enabled);
  const staffRolesEnabled = staffRolesSwitch || maxStaff > 1;
  const hasOwnerPin = Boolean(raw.owner_pin_set);
  const mode: ReceptionMode = staffRolesEnabled && storedMode === 'reception' ? 'reception' : 'owner';

  const enterReception = useCallback(() => {
    if (!staffRolesEnabled) return;
    if (!hasOwnerPin) {
      pendingEnterRef.current = true;
      setPinCurrent(''); setPinNext(''); setPinConfirm(''); setPinError('');
      setPinDialog('create');
      return;
    }
    applyMode('reception');
  }, [staffRolesEnabled, hasOwnerPin, applyMode]);

  const requestExitReception = useCallback(() => {
    if (mode !== 'reception') return;
    setPinCurrent(''); setPinNext(''); setPinConfirm(''); setPinError('');
    setPinDialog('exit');
  }, [mode]);

  const openPinDialog = useCallback((kind: 'create' | 'change') => {
    pendingEnterRef.current = false;
    setPinCurrent(''); setPinNext(''); setPinConfirm(''); setPinError('');
    setPinDialog(kind);
  }, []);

  const saveOwnerPin = useCallback(async (currentPin: string, newPin: string) => {
    try {
      const { data, error } = await supabase.rpc('set_owner_pin', {
        p_current_pin: currentPin.trim() ? currentPin.trim() : null,
        p_new_pin: newPin.trim(),
      });
      if (error) return { ok: false, message: error.message || 'Sin conexión con el servidor.' };
      const res = data as any;
      if (res && res.ok === true) {
        await refresh();
        return { ok: true };
      }
      return { ok: false, message: mapPinError(res?.error, res?.message) };
    } catch (e: any) {
      return { ok: false, message: e?.message || 'No se pudo conectar para guardar el PIN.' };
    }
  }, [refresh]);

  const verifyOwnerPin = useCallback(async (pin: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase.rpc('verify_owner_pin', { p_pin: pin.trim() });
      return !error && data === true;
    } catch {
      return false;
    }
  }, []);

  const closePinDialog = useCallback(() => {
    if (pinBusy) return;
    pendingEnterRef.current = false;
    setPinDialog(null);
    setPinError('');
    setPinCurrent(''); setPinNext(''); setPinConfirm('');
  }, [pinBusy]);

  const submitPinDialog = async () => {
    if (pinBusy || !pinDialog) return;
    setPinError('');
    if (pinDialog === 'exit') {
      if (!/^\d{4,6}$/.test(pinNext.trim())) { setPinError('Ingresá el PIN de 4 a 6 dígitos.'); return; }
      setPinBusy(true);
      const ok = await verifyOwnerPin(pinNext);
      setPinBusy(false);
      if (ok) {
        applyMode('owner');
        setPinDialog(null);
        setPinNext('');
      } else {
        setPinError('PIN incorrecto. Por seguridad, después de 5 intentos fallidos se bloquea por 30 segundos.');
        void refresh();
      }
      return;
    }
    const next = pinNext.trim();
    if (!/^\d{4,6}$/.test(next)) { setPinError('El PIN nuevo debe tener entre 4 y 6 dígitos numéricos.'); return; }
    if (next !== pinConfirm.trim()) { setPinError('La confirmación del PIN no coincide.'); return; }
    if (pinDialog === 'change' && !pinCurrent.trim()) { setPinError('Ingresá tu PIN actual para cambiarlo.'); return; }
    setPinBusy(true);
    const r = await saveOwnerPin(pinCurrent, next);
    setPinBusy(false);
    if (!r.ok) { setPinError(r.message || 'No se pudo guardar el PIN.'); return; }
    setPinDialog(null);
    setPinCurrent(''); setPinNext(''); setPinConfirm('');
    if (pendingEnterRef.current) {
      pendingEnterRef.current = false;
      applyMode('reception');
    } else {
      showMsg('PIN guardado', 'El PIN del Dueño quedó protegido de forma segura (bcrypt).');
    }
  };

  const value = useMemo<PlanFeaturesValue>(() => ({
    loading,
    planCode: String(raw.code || ''),
    planName: String(raw.name || ''),
    planPrice: Number(raw.price || 0),
    maxStaff,
    maxDevices: Math.max(1, Number(raw.max_devices || 1)),
    staffRolesSwitch,
    staffRolesEnabled,
    onlineBookingEnabled: Boolean(raw.online_booking_enabled),
    advancedReports: Boolean(raw.advanced_reports),
    adFree: Boolean(raw.ad_free),
    technicalSheetsEnabled: raw.technical_sheets_enabled !== false,
    digitalConsentsEnabled: Boolean(raw.digital_consents_enabled),
    giftCardsEnabled: Boolean(raw.gift_cards_enabled),
    sessionPackagesEnabled: Boolean(raw.session_packages_enabled),
    stockAlertsEnabled: Boolean(raw.stock_alerts_enabled),
    aiAssistantEnabled: Boolean(raw.ai_assistant_enabled),
    referralsEnabled: raw.referrals_enabled !== false,
    mode,
    isReception: mode === 'reception',
    hasOwnerPin,
    refresh,
    enterReception,
    requestExitReception,
    openPinDialog,
    saveOwnerPin,
    verifyOwnerPin,
    clearReceptionOnSignOut,
    openUpgrade: (res: string) => setUpgradeResource(res || 'advanced_reports'),
    closeUpgrade: () => setUpgradeResource(null),
  }), [
    loading, raw, maxStaff, staffRolesSwitch, staffRolesEnabled, mode, hasOwnerPin,
    refresh, enterReception, requestExitReception, openPinDialog, saveOwnerPin, verifyOwnerPin, clearReceptionOnSignOut,
  ]);

  return (
    <PlanFeaturesCtx.Provider value={value}>
      {children}
      <Modal transparent visible={pinDialog !== null} animationType="fade" onRequestClose={closePinDialog}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 22 }}>
          <View style={[S.card, { marginBottom: 0 }]}>
            <View style={[S.row, { gap: 10, marginBottom: 8 }]}>
              {pinDialog === 'exit' ? <Lock size={22} color={C.accent} /> : <ShieldCheck size={22} color={C.accent} />}
              <Text style={[S.title, { fontSize: 17, flex: 1 }]}>
                {pinDialog === 'exit' ? 'Volver a Modo Dueño' : pinDialog === 'change' ? 'Cambiar PIN del Dueño' : 'Configurar PIN del Dueño'}
              </Text>
            </View>
            {pinDialog === 'exit' ? (
              <>
                <Text style={[S.sub, { marginBottom: 12, lineHeight: 19 }]}>Ingresá el PIN del Dueño para volver a ver balances, costos, comisiones y configuración.</Text>
                <Field label="PIN del Dueño" value={pinNext} onChangeText={setPinNext} keyboardType="number-pad" secureTextEntry maxLength={6} autoFocus />
                {pinError ? <Text style={{ color: C.danger, marginBottom: 10, fontSize: 13 }}>{pinError}</Text> : null}
                <Btn title={pinBusy ? 'Verificando...' : 'Desbloquear Modo Dueño'} onPress={() => void submitPinDialog()} disabled={pinBusy} />
                <Btn kind="ghost" title="Cancelar" onPress={closePinDialog} disabled={pinBusy} style={{ marginTop: 8 }} />
                <View style={{ borderTopWidth: 1, borderTopColor: C.border, marginTop: 14, paddingTop: 12 }}>
                  <Text style={[S.small, { lineHeight: 18, marginBottom: 8 }]}>
                    ¿Olvidaste el PIN? Si sos el Dueño, cerrá sesión e ingresá de nuevo con tu cuenta (Google o email). Por seguridad volverás en Modo Dueño y podrás definir un PIN nuevo desde Ajustes.
                  </Text>
                  <Btn kind="ghost" title="Cerrar sesión (recuperación del Dueño)" disabled={pinBusy} onPress={async () => {
                    setPinDialog(null);
                    await clearReceptionOnSignOut();
                    await auth.signOut();
                  }} />
                </View>
              </>
            ) : (
              <>
                <Text style={[S.sub, { marginBottom: 12, lineHeight: 19 }]}>
                  {pinDialog === 'change'
                    ? 'Para cambiar el PIN necesitás ingresar el actual. Solo el Dueño conoce este PIN.'
                    : 'Este PIN protege el regreso a Modo Dueño desde Recepción. No se guarda en el teléfono: se verifica cifrado con bcrypt en el servidor.'}
                </Text>
                {pinDialog === 'change' || (pinDialog === 'create' && hasOwnerPin) ? (
                  <Field label="PIN actual" value={pinCurrent} onChangeText={setPinCurrent} keyboardType="number-pad" secureTextEntry maxLength={6} />
                ) : null}
                <Field label="Nuevo PIN (4 a 6 dígitos)" value={pinNext} onChangeText={setPinNext} keyboardType="number-pad" secureTextEntry maxLength={6} />
                <Field label="Repetir nuevo PIN" value={pinConfirm} onChangeText={setPinConfirm} keyboardType="number-pad" secureTextEntry maxLength={6} />
                {pinError ? <Text style={{ color: C.danger, marginBottom: 10, fontSize: 13 }}>{pinError}</Text> : null}
                <Btn title={pinBusy ? 'Guardando...' : 'Guardar PIN'} onPress={() => void submitPinDialog()} disabled={pinBusy} />
                <Btn kind="ghost" title="Cancelar" onPress={closePinDialog} disabled={pinBusy} style={{ marginTop: 8 }} />
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <UpgradeDialog resource={upgradeResource} onClose={() => setUpgradeResource(null)} />
    </PlanFeaturesCtx.Provider>
  );
}

