import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, AppState, Linking as RNLinking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import type { Session } from '@supabase/supabase-js';
import { MapPin } from 'lucide-react-native';
import { C } from './theme';
import { supabase, cloudConfigured } from './cloud';
import { PANEL_URL } from './config';
import { PROVINCES, normalizeArPhone, provinceFromRegion, isEmail, passwordProblem } from './ar';
import { S, Btn, Field, Chip, Sheet } from './ui';
import { checkAppAccess, type AppAccess } from './access';
import { clearAccessSnapshot } from './accessCache';
import { syncCloudBackup } from './cloudBackup';
import { createMembershipCheckout, ensureMembershipRow, fetchActivePlans, fetchMembership, membershipAllowed, membershipReason, planPeriodLabel, subscribeMembership, type AppMembership, type MembershipPlan } from './membership';
import { applyAccountIsolation, SIM_END_USER_KEY } from './accountIsolation';

WebBrowser.maybeCompleteAuthSession();

function authRedirectUrl(): string {
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://aesthetic-studio-pc.vercel.app';
  }
  return Linking.createURL('auth-callback');
}

function notifyAuth(title: string, message?: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}

function readWebAuthUrlError(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    const qp = new URLSearchParams(window.location.search || '');
    const raw = hash.get('error_description') || qp.get('error_description') || hash.get('error') || qp.get('error');
    return raw ? decodeURIComponent(raw.replace(/\+/g, ' ')) : null;
  } catch {
    return null;
  }
}

function readWebPaymentStatus(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const qp = new URLSearchParams(window.location.search || '');
    const raw = (qp.get('mp_status') || qp.get('status') || '').trim().toLowerCase();
    if (!raw) return null;
    if (raw === 'approved' || raw === 'success' || raw === 'pending' || raw === 'in_process' || raw === 'failure' || raw === 'rejected') return raw;
    return raw;
  } catch {
    return null;
  }
}

function cleanWebPaymentStatusUrl() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const keys = ['mp_status', 'status', 'collection_status', 'payment_id', 'preference_id', 'external_reference', 'merchant_order_id', 'mp_source', 'type'];
    let changed = false;
    for (const k of keys) {
      if (url.searchParams.has(k)) { url.searchParams.delete(k); changed = true; }
    }
    if (changed) window.history.replaceState(window.history.state, '', url.pathname + (url.search ? `?${url.searchParams.toString()}` : '') + url.hash);
  } catch {}
}

function isPaymentReturnUrl(rawUrl: string | null): boolean {
  if (!rawUrl) return false;
  try {
    if (rawUrl.startsWith('estudiounas://payment-return')) return true;
    const u = new URL(rawUrl);
    return u.pathname === '/payment-return' || u.pathname.endsWith('/payment-return');
  } catch {
    return rawUrl.includes('payment-return');
  }
}

function cleanWebAuthCallbackUrl() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const hash = url.hash || '';
    const isAuthPath = url.pathname === '/auth-callback' || url.pathname.endsWith('/auth-callback');
    const authHashKeys = ['access_token', 'refresh_token', 'expires_in', 'token_type', 'provider_token', 'error', 'error_description'];
    const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
    const hasAuthHash = authHashKeys.some((k) => hashParams.has(k)) || (hash.length > 1 && isAuthPath);
    const hasAuthQuery = ['code', 'access_token', 'refresh_token', 'error', 'error_description', 'error_code'].some((k) => url.searchParams.has(k));
    if (!isAuthPath && !hasAuthHash && !hasAuthQuery) return;
    window.history.replaceState(window.history.state, '', '/');
  } catch {}
}

async function consumeWebAuthHashSession(): Promise<void> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const hash = (window.location.hash || '').replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    const at = params.get('access_token');
    const rt = params.get('refresh_token');
    if (at && rt) {
      const { error } = await supabase.auth.setSession({ access_token: at, refresh_token: rt });
      if (error) console.warn('[auth.web.hash]', error.message);
    }
  } catch (e: any) {
    console.warn('[auth.web.hash]', e?.message || e);
  }
}

async function handleNativeAuthUrl(rawUrl: string | null) {
  if (!rawUrl || Platform.OS === 'web' || !rawUrl.startsWith('estudiounas://')) return;
  try {
    const hash = rawUrl.includes('#') ? rawUrl.split('#')[1] : '';
    const query = rawUrl.includes('?') ? rawUrl.split('?')[1].split('#')[0] : '';
    const frag = new URLSearchParams(hash);
    const qp = new URLSearchParams(query);
    const oauthErr = frag.get('error_description') || qp.get('error_description');
    if (oauthErr) { notifyAuth('No se pudo iniciar sesiÃƒÂ³n', oauthErr); return; }
    const at = frag.get('access_token') || qp.get('access_token');
    const rt = frag.get('refresh_token') || qp.get('refresh_token');
    if (at && rt) {
      const { error } = await supabase.auth.setSession({ access_token: at, refresh_token: rt });
      if (error) notifyAuth('No se pudo iniciar sesiÃƒÂ³n', error.message);
      return;
    }
    const code = qp.get('code');
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) notifyAuth('No se pudo iniciar sesiÃƒÂ³n', error.message);
    }
  } catch (e: any) {
    console.warn('[auth.deeplink]', e?.message || e);
  }
}

export interface Profile { id: string; business_name: string; phone: string | null; province: string | null; city: string | null; slug: string }
interface AuthState {
  loading: boolean; session: Session | null; profile: Profile | null; access: AppAccess | null; accessLoading: boolean; membership: AppMembership | null; membershipLoading: boolean;
  isRealDeveloper: boolean; isSimulatingEndUser: boolean; isEffectiveDev: boolean; setSimulatingEndUser: (value: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>; refreshAccess: () => Promise<void>; refreshMembership: () => Promise<void>; signOut: () => Promise<void>;
}
export const AuthCtx = createContext<AuthState>({
  loading: true, session: null, profile: null, access: null, accessLoading: false, membership: null, membershipLoading: false,
  isRealDeveloper: false, isSimulatingEndUser: false, isEffectiveDev: false, setSimulatingEndUser: async () => {},
  refreshProfile: async () => {}, refreshAccess: async () => {}, refreshMembership: async () => {}, signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [access, setAccess] = useState<AppAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [membership, setMembership] = useState<AppMembership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(true);
  const [isSimulatingEndUser, setIsSimulatingEndUser] = useState(false);
  const activeUidRef = useRef<string | null>(null);
  const generationRef = useRef(0);

  const loadProfile = useCallback(async (s: Session) => {
    const uid = s.user.id;
    const meta = (s.user.user_metadata || {}) as Record<string, unknown>;
    const { data: existing } = await supabase.from('profiles').select('id, business_name, phone, province, city, slug').eq('id', uid).maybeSingle();
    if (existing) {
      setProfile(existing as Profile);
      return;
    }
    const rawPhone = String(meta.phone || '').replace(/^\+?549/, '');
    const phone = normalizeArPhone(rawPhone) || null;
    const rawProvince = String(meta.province || '');
    const province = PROVINCES.find((p) => p.name === rawProvince.trim())?.name || null;
    const business = String(meta.business_name || meta.full_name || s.user.email?.split('@')[0] || 'Mi estudio').trim().slice(0, 80) || 'Mi estudio';
    const { data } = await supabase.from('profiles').upsert({
      id: uid,
      business_name: business,
      phone,
      province,
      city: typeof meta.city === 'string' ? meta.city.slice(0, 80) : null,
    }, { onConflict: 'id' }).select('id, business_name, phone, province, city, slug').maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }, []);
  const loadAccess = useCallback(async (userId?: string) => {
    setAccessLoading(true);
    try { setAccess(await checkAppAccess(userId)); }
    catch { setAccess({ ok: false, blocked: true, reason: 'offline', access: 'offline', message: 'No se pudo verificar el acceso.' }); }
    finally { setAccessLoading(false); }
  }, []);
  const loadMembership = useCallback(async (s: Session) => {
    setMembershipLoading(true);
    try {
      const m = (await fetchMembership(s.user.id)) || (await ensureMembershipRow(s.user.id, s.user.email));
      setMembership(m);
    } catch { setMembership(null); }
    finally { setMembershipLoading(false); }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(SIM_END_USER_KEY);
        if (alive) setIsSimulatingEndUser(saved === '1');
      } catch {
        if (alive) setIsSimulatingEndUser(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const webUrlError = readWebAuthUrlError();
    (async () => {
      try {
        if (cloudConfigured) {
          await consumeWebAuthHashSession();
          const { data } = await supabase.auth.getSession();
          cleanWebAuthCallbackUrl();
          if (webUrlError) notifyAuth('No se pudo iniciar sesiÃƒÂ³n', webUrlError);
          if (!alive) return;
          const uid = data.session?.user?.id ?? null;
          activeUidRef.current = uid;
          if (uid) {
            try { await applyAccountIsolation(uid); } catch {}
          }
          if (!alive) return;
          if (!data.session) { setMembershipLoading(false); return; }
          setSession(data.session);
          await Promise.all([loadProfile(data.session), loadAccess(uid || undefined), loadMembership(data.session)]);
        } else {
          setMembershipLoading(false);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    let nativeLinkSub: { remove: () => void } | null = null;
    const onNativeUrl = (u: string | null) => {
      if (isPaymentReturnUrl(u)) {
        const uid = activeUidRef.current;
        if (uid) { void loadAccess(uid); }
        void supabase.auth.getSession().then(({ data }) => { if (data.session) { void loadAccess(data.session.user.id); void loadMembership(data.session); } }).catch(() => {});
        return;
      }
      void handleNativeAuthUrl(u);
    };
    if (Platform.OS !== 'web') {
      void RNLinking.getInitialURL().then((u) => onNativeUrl(u ?? null)).catch(() => {});
      nativeLinkSub = RNLinking.addEventListener('url', (ev) => { onNativeUrl(ev?.url || null); });
    }
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!alive) return;
      if (_event === 'SIGNED_IN' || _event === 'TOKEN_REFRESHED' || _event === 'INITIAL_SESSION') cleanWebAuthCallbackUrl();
      const uid = s?.user?.id ?? null;
      const changed = uid !== activeUidRef.current;
      activeUidRef.current = uid;
      setSession(s);
      if (changed) {
        const generation = ++generationRef.current;
        setProfile(null);
        setAccess(null);
        setMembership(null);
        setAccessLoading(false);
        setMembershipLoading(false);
        void (async () => {
          try { await applyAccountIsolation(uid); } catch {}
          if (!alive || generation !== generationRef.current) return;
          if (s) await Promise.all([loadProfile(s), loadAccess(uid || undefined), loadMembership(s)]);
          else setMembershipLoading(false);
        })();
        return;
      }
      if (s) {
        const generation = generationRef.current;
          setTimeout(() => {
            if (alive && generation === generationRef.current) void Promise.all([loadProfile(s), loadAccess(uid || undefined), loadMembership(s)]);
          }, 0);
      } else {
        setProfile(null);
        setAccess(null);
        setMembership(null);
        setMembershipLoading(false);
        setAccessLoading(false);
      }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); nativeLinkSub?.remove(); };
  }, [loadProfile, loadAccess, loadMembership]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    let prev: AppMembership | null = null;
    const unsub = subscribeMembership(uid, (m) => {
      const changed = prev && (prev.status !== m.status || prev.expires_at !== m.expires_at || prev.plan_code !== m.plan_code);
      prev = m;
      setMembership(m);
      if (changed) void loadAccess(uid);
    });
    const revalidate = () => { void loadAccess(uid); void supabase.auth.getSession().then(({ data }) => { if (data.session) void loadMembership(data.session); }).catch(() => {}); };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') revalidate();
    });
    // retorno web (?mp_status=) y deep link de pago
    const webMp = readWebPaymentStatus();
    if (webMp) {
      cleanWebPaymentStatusUrl();
      revalidate();
    }
    let nativeLinkSub: { remove: () => void } | null = null;
    if (Platform.OS !== 'web') {
      void RNLinking.getInitialURL().then((u) => { if (isPaymentReturnUrl(u ?? null)) revalidate(); }).catch(() => {});
      nativeLinkSub = RNLinking.addEventListener('url', (ev) => { if (isPaymentReturnUrl(ev?.url || null)) revalidate(); });
    } else if (typeof window !== 'undefined') {
      const onOnline = () => revalidate();
      const onVisible = () => { if (document.visibilityState === 'visible') revalidate(); };
      window.addEventListener('online', onOnline);
      window.addEventListener('focus', onOnline);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        unsub(); sub.remove(); nativeLinkSub?.remove();
        window.removeEventListener('online', onOnline);
        window.removeEventListener('focus', onOnline);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }
    return () => { unsub(); sub.remove(); nativeLinkSub?.remove(); };
  }, [session?.user?.id, loadAccess, loadMembership]);

  const isRealDeveloper = access?.mode === 'developer' || access?.role === 'developer';
  const isEffectiveDev = isRealDeveloper && !isSimulatingEndUser;
  const setSimulatingEndUser = useCallback(async (value: boolean) => {
    const next = Boolean(value);
    setIsSimulatingEndUser(next);
    try {
      await AsyncStorage.setItem(SIM_END_USER_KEY, next ? '1' : '0');
    } catch {}
  }, []);

  const value: AuthState = {
    loading, session, profile, access, accessLoading, membership, membershipLoading,
    isRealDeveloper, isSimulatingEndUser, isEffectiveDev, setSimulatingEndUser,
    refreshProfile: async () => { if (session) await loadProfile(session); },
    refreshAccess: async () => { await loadAccess(session?.user?.id); },
    refreshMembership: async () => { if (session) await loadMembership(session); },
    signOut: async () => {
      const generation = ++generationRef.current;
      await clearAccessSnapshot(activeUidRef.current || '');
      activeUidRef.current = null;
      try { await supabase.auth.signOut(); } catch {}
      setSession(null);
      setProfile(null);
      setAccess(null);
      setMembership(null);
      setAccessLoading(false);
      setMembershipLoading(false);
      setIsSimulatingEndUser(false);
      try { await applyAccountIsolation(null); } catch {}
      if (generation !== generationRef.current) return;
    },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const profileIncomplete = (p: Profile | null) => !p || !p.phone || !p.province;

/** Todas las funciones de la app quedan bloqueadas hasta iniciar sesiÃƒÂ³n. */
function CloudSync({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try { await applyAccountIsolation(ownerId); } catch {}
      try { await syncCloudBackup(ownerId); } catch {}
      if (alive) setDone(true);
    })();
    return () => { alive = false; };
  }, [ownerId]);
  if (!done) return <Centered><ActivityIndicator color={C.accent} /><Text style={[S.sub,{marginTop:10}]}>Sincronizando tus datos...</Text></Centered>;
  return <>{children}</>;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const a = useContext(AuthCtx);
  if (a.loading || (a.membershipLoading && !a.membership)) return <Centered><ActivityIndicator color={C.accent} /><Text style={[S.sub,{marginTop:10}]}>Verificando acceso...</Text></Centered>;
  if (!a.session) return <AuthScreen />;
  if (!a.profile) return <Centered><ActivityIndicator color={C.accent} /><Btn kind="ghost" title="Reintentar" onPress={a.refreshProfile} style={{ marginTop: 16 }} /></Centered>;
  if (profileIncomplete(a.profile)) return <CompleteProfile />;
  if (a.accessLoading && !a.access) return <Centered><ActivityIndicator color={C.accent} /><Text style={[S.sub,{marginTop:10}]}>Verificando acceso...</Text></Centered>;
  const accessBlocked = !!a.access && (a.access.blocked || a.access.ok === false);
  const membershipBlocked = !membershipAllowed(a.membership, a.access);
  return <CloudSync key={a.profile.id} ownerId={a.profile.id}>{accessBlocked || membershipBlocked
    ? <BlockedAccess detail={membershipBlocked ? membershipReason(a.membership, a.access) : undefined} />
    : <>{children}</>}</CloudSync>;
}

function Centered({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>{children}</View>;
}

function BlockedAccess({ detail }: { detail?: string }) {
  const { access, refreshAccess, signOut, refreshMembership, membership } = useContext(AuthCtx);
  const [busyType, setBusyType] = useState<'one_time' | 'recurring' | null>(null);
  const busyRef = useRef(false);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState('');
  const [selected, setSelected] = useState<string>('');
  const [coupon, setCoupon] = useState<string>('');
  const r = detail || access?.reason || access?.access;
  const reason = r === 'session_expired' || r === 'unauthorized' || r === 'missing_session' ? 'Tu sesiÃƒÂ³n venciÃƒÂ³. IniciÃƒÂ¡ sesiÃƒÂ³n de nuevo.'
    : r === 'update_required' ? (access?.message || 'NecesitÃƒÂ¡s instalar la versiÃƒÂ³n obligatoria para continuar.')
    : r === 'expired' ? 'Tu membresÃƒÂ­a venciÃƒÂ³.'
    : r === 'disabled' ? 'Tu acceso estÃƒÂ¡ inhabilitado.'
    : r === 'version_blocked' ? 'NecesitÃƒÂ¡s actualizar la app.'
    : r === 'kill_switch' ? 'Servicio bloqueado temporalmente por seguridad.'
    : r === 'device_limit_reached' || r === 'device_blocked' ? `Alcanzaste el lÃƒÂ­mite de dispositivos (${access?.max_devices ?? 1}). DesvinculÃƒÂ¡ un equipo desde AppCommand Center o contactÃƒÂ¡ al administrador.`
    : r === 'membership_inactive' ? 'Tu membresÃƒÂ­a no estÃƒÂ¡ activa en este dispositivo.'
    : r === 'offline' || r === 'offline_network' ? 'Sin conexiÃƒÂ³n y sin verificaciÃƒÂ³n vigente. ReconectÃƒÂ¡ para validar tu acceso.'
    : r === 'pending_payment' ? 'Tu membresÃƒÂ­a todavÃƒÂ­a no estÃƒÂ¡ activa. ElegÃƒÂ­ un plan y completÃƒÂ¡ el pago para activar la app.'
    : 'No tenÃƒÂ©s una membresÃƒÂ­a activa. ElegÃƒÂ­ un plan para continuar.';
  const hardBlockedReasons = ['disabled', 'device_blocked', 'kill_switch', 'version_blocked', 'update_required'];
  const canPay = !hardBlockedReasons.includes(String(r));
  const [loadKey, setLoadKey] = useState(0);
  const reloadPlans = () => setLoadKey((k) => k + 1);

  useEffect(() => {
    if (!canPay) return;
    let alive = true;
    const base = (PANEL_URL || "").replace(/\/$/, "");
    if (base) {
      try {
        const ctrl = new AbortController();
        const tId = setTimeout(() => ctrl.abort(), 4000);
        fetch(`${base}/api/app/checkout`, { method: "OPTIONS", signal: ctrl.signal }).catch(() => {}).finally(() => clearTimeout(tId));
      } catch {}
    }
    void (async () => {
      setPlansLoading(true);
      setPlansError('');
      try {
        const rows = await fetchActivePlans();
        if (!alive) return;
        const safeRows = Array.isArray(rows) ? rows.filter((p) => p && typeof p === 'object') : [];
        setPlans(safeRows);
        const current = String(membership?.plan_code || '').trim();
        const preferred = safeRows.find((p) => p.code === current)?.code || safeRows[0]?.code || '';
        setSelected((prev) => prev || preferred);
      } catch (e: any) {
        if (alive) {
          console.warn('[auth] cargar planes fallÃƒÂ³:', e?.message || e);
          setPlansError(e?.message || 'No se pudieron cargar los planes.');
          setPlans([]);
        }
      } finally {
        if (alive) setPlansLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [canPay, membership?.plan_code, loadKey]);

  const selectedPlan = (Array.isArray(plans) ? plans : []).find((p) => p && p.code === selected) || null;
  const pay = async (type: 'one_time' | 'recurring') => {
    if (busyRef.current) return;
    if (!selectedPlan) return notifyAuth('ElegÃƒÂ­ un plan', 'SeleccionÃƒÂ¡ una membresÃƒÂ­a antes de pagar.');
    busyRef.current = true;
    setBusyType(type);
    try {
      await createMembershipCheckout(type, selectedPlan.code, coupon);
      await refreshMembership();
    } catch (e: any) {
      console.warn('[paywall.checkout error]', e);
      notifyAuth('Aviso de pago', e?.message || 'No se pudo iniciar el pago. IntentÃƒÂ¡ de nuevo.');
    } finally {
      busyRef.current = false;
      setBusyType(null);
    }
  };
  const expiresLabel = (() => {
    const raw = access?.subscription_end;
    if (!raw) return '';
    const d = new Date(raw);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString('es-AR') : '';
  })();

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 24, paddingTop: 36, paddingBottom: 40 }}>
      <Text style={S.h2}>ActivÃƒÂ¡ tu membresÃƒÂ­a</Text>
      <Text style={[S.sub, { marginTop: 10 }]}>{reason}</Text>
      <Text style={[S.small, { marginTop: 8 }]}>La app se desbloquea reciÃƒÂ©n cuando el pago queda confirmado.</Text>
      {access?.message ? <Text style={[S.small, { marginTop: 8 }]}>Detalle: {String(access.message)}</Text> : null}
      {detail ? <Text style={[S.small, { marginTop: 8 }]}>Estado: {String(detail)}</Text> : null}
      {expiresLabel ? <Text style={[S.small, { marginTop: 8 }]}>Vence: {expiresLabel}</Text> : null}
      {r === 'update_required' && access?.update_url ? (
        <Btn title="Descargar versiÃƒÂ³n obligatoria" onPress={() => void Linking.openURL(String(access.update_url))} style={{ marginTop: 16, alignSelf: 'stretch' }} />
      ) : null}

      {canPay ? (
        <View style={{ marginTop: 18 }}>
          <Text style={S.label}>ElegÃƒÂ­ tu plan</Text>
          {plansLoading ? <ActivityIndicator color={C.accent} style={{ marginVertical: 10 }} /> : null}
          {plansError ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={[S.small, { color: '#f59e0b', marginBottom: 6 }]}>{plansError}</Text>
              <Btn kind="ghost" title="Reintentar cargar planes" onPress={reloadPlans} style={{ alignSelf: 'stretch' }} />
            </View>
          ) : null}
          {!plansLoading && (!Array.isArray(plans) || !plans.length) && !plansError ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={[S.small, { marginBottom: 6 }]}>No hay planes activos cargados.</Text>
              <Btn kind="ghost" title="Reintentar cargar planes" onPress={reloadPlans} style={{ alignSelf: 'stretch' }} />
            </View>
          ) : null}
          {(Array.isArray(plans) ? plans : []).map((p, idx) => {
            const code = String(p?.code || `plan-${idx}`);
            const active = selected === code;
            const features = Array.isArray(p?.features) ? p.features : [];
            const price = Number(p?.price);
            const maxDevices = Math.max(1, Number.isFinite(Number(p?.max_devices)) ? Number(p.max_devices) : 1);
            return (
              <TouchableOpacity key={code} onPress={() => setSelected(code)} style={[S.card, { marginBottom: 10, borderWidth: 1.5, borderColor: active ? C.accent : C.border, backgroundColor: active ? '#2A2328' : C.card }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }}>{String(p?.name || 'Plan')}</Text>
                    <Text style={[S.small, { marginTop: 4 }]}>
                      {maxDevices} dispositivo{maxDevices === 1 ? '' : 's'}
                      {` Ã‚Â· ${Math.max(1, Number.isFinite(Number(p?.max_staff)) ? Number(p.max_staff) : 1)} profesional${Math.max(1, Number.isFinite(Number(p?.max_staff)) ? Number(p.max_staff) : 1) === 1 ? '' : 'es'}`}
                      {p?.online_booking_enabled ? ' Ã‚Â· agenda online' : ''}
                    </Text>
                    {features.slice(0, 4).map((f, i) => <Text key={i} style={[S.small, { marginTop: 2 }]}>Ã¢â‚¬Â¢ {String(f ?? '')}</Text>)}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: C.accent, fontWeight: '700', fontSize: 18 }}>${Number.isFinite(price) ? Math.round(price).toLocaleString('es-AR') : '0'}</Text>
                    <Text style={S.small}>{planPeriodLabel(p as any)}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
          <Text style={[S.label, { marginTop: 14 }]}>CupÃƒÂ³n de descuento (opcional)</Text>
          <TextInput
            value={coupon}
            onChangeText={(v) => setCoupon(v.toUpperCase().trim())}
            placeholder="Ej: BIENVENIDO10"
            autoCapitalize="characters"
            style={{ borderWidth: 1, borderColor: C.border, borderRadius: 12, color: C.text, paddingHorizontal: 14, paddingVertical: 10, marginTop: 6 }}
          />
          {selectedPlan ? (
            <>
              <Btn
                title={busyType === 'one_time' ? 'Conectando con Mercado Pago...' : `Pagar ${selectedPlan.name} (${planPeriodLabel(selectedPlan)})`}
                icon={busyType === 'one_time' ? <ActivityIndicator size="small" color="#fff" /> : undefined}
                onPress={() => void pay('one_time')}
                disabled={!!busyType}
                style={{ marginTop: 8, alignSelf: 'stretch' }}
              />
              <Btn
                kind="ghost"
                title={busyType === 'recurring' ? 'Conectando con Mercado Pago...' : `Suscribirme a ${selectedPlan.name} (dÃƒÂ©bito automÃƒÂ¡tico)`}
                icon={busyType === 'recurring' ? <ActivityIndicator size="small" color={C.text} /> : undefined}
                onPress={() => void pay('recurring')}
                disabled={!!busyType}
                style={{ marginTop: 10, alignSelf: 'stretch' }}
              />
            </>
          ) : null}
        </View>
      ) : null}

      <Btn kind="ghost" title="Ya paguÃƒÂ© / Reintentar" onPress={async () => { await refreshAccess(); await refreshMembership(); }} style={{ marginTop: 14, alignSelf: 'stretch' }} />
      <Btn kind="ghost" title="Cerrar sesiÃƒÂ³n" onPress={signOut} style={{ marginTop: 10, alignSelf: 'stretch' }} />
    </ScrollView>
  );
}
/* ---------- Datos del negocio (compartido por registro y completar perfil) ---------- */
interface Draft { business: string; province: string; city: string; area: string; number: string }
const emptyDraft: Draft = { business: '', province: '', city: '', area: '', number: '' };

function validateDraft(d: Draft): { error?: string; phone?: string; province?: string } {
  if (d.business.trim().length < 2) return { error: 'EscribÃƒÂ­ el nombre de tu negocio.' };
  const province = PROVINCES.find((p) => p.name === d.province.trim())?.name;
  if (!province) return { error: 'ElegÃƒÂ­ tu provincia de la lista.' };
  const phone = normalizeArPhone(d.number);
  if (!phone) return { error: 'Celular invÃƒÂ¡lido. IngresÃƒÂ¡ tu nÃƒÂºmero con cÃƒÂ³digo de ÃƒÂ¡rea, ej: 381 4123456.' };
  return { phone, province };
}

function ProfileFields({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const [pick, setPick] = useState(false);
  const useLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return Alert.alert('Sin permiso', 'PodÃƒÂ©s elegir tu provincia a mano.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [g] = await Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      if (!g || g.isoCountryCode !== 'AR') return Alert.alert('UbicaciÃƒÂ³n fuera de Argentina', 'Esta app es para negocios de Argentina. ElegÃƒÂ­ tu provincia a mano.');
      const prov = provinceFromRegion(g.region, g.city);
      if (!prov) return Alert.alert('No pudimos detectar la provincia', 'Elegila a mano.');
      const hint = PROVINCES.find((p) => p.name === prov);
      set({ province: prov, city: d.city || g.city || g.subregion || '', area: d.area || (hint ? hint.area : ''), number: d.number });
    } catch {
      Alert.alert('No se pudo obtener la ubicaciÃƒÂ³n', 'ElegÃƒÂ­ tu provincia a mano.');
    }
  };
  return (
    <>
      <Field label="Nombre del negocio" value={d.business} onChangeText={(v) => set({ business: v.slice(0, 80) })} />
      <Text style={S.label}>Provincia</Text>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
        <Btn kind="ghost" title={d.province || 'Elegir provincia'} onPress={() => setPick(true)} style={{ flex: 1 }} />
        <Btn kind="ghost" title="Mi ubicaciÃƒÂ³n" icon={<MapPin size={16} color={C.text} />} onPress={useLocation} />
      </View>
      <Field label="Localidad" value={d.city} onChangeText={(v) => set({ city: v.slice(0, 80) })} />
      <Field label="Celular (con cÃƒÂ³digo de ÃƒÂ¡rea, sin 0 ni 15)" value={d.number} onChangeText={(v) => set({ number: v.replace(/[^\d\s-]/g, '').slice(0, 16) })} keyboardType="phone-pad" placeholder="Ej: 381 4123456" />
      <Text style={[S.small, { marginTop: -8, marginBottom: 12 }]}>Se guarda con formato internacional para WhatsApp.</Text>
      <Sheet visible={pick} title="Provincia" onClose={() => setPick(false)}>
        {PROVINCES.map((p) => (
            <TouchableOpacity key={p.name} style={[S.card, { paddingVertical: 12, marginBottom: 8 }]} onPress={() => { set({ province: p.name, area: p.area }); setPick(false); }}>
            <Text style={{ color: C.text }}>{p.name}</Text>
          </TouchableOpacity>
        ))}
      </Sheet>
    </>
  );
}

export function CompleteProfile() {
  const { profile, refreshProfile, signOut } = useContext(AuthCtx);
  const [d, setD] = useState<Draft>({
    business: profile?.business_name ?? '',
    province: profile?.province ?? '',
    city: profile?.city ?? '',
    area: '',
    number: profile?.phone ? profile.phone.replace(/^549/, '') : '',
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const v = validateDraft(d);
    if (v.error || !profile) return notifyAuth('RevisÃƒÂ¡ los datos', v.error);
    setBusy(true);
    const { data, error } = await supabase
      .from('profiles')
      .update({ business_name: d.business.trim(), phone: v.phone, province: v.province, city: d.city.trim() || null })
      .eq('id', profile.id)
      .select('id')
      .maybeSingle();
    setBusy(false);
    if (error) return notifyAuth('No se pudo guardar', `${error.message || 'ProbÃƒÂ¡ de nuevo.'}\n\nProvincia: ${v.province || '-'}\nCelular: ${v.phone || '-'}`);
    if (!data) return notifyAuth('No se pudo guardar', 'No se encontrÃƒÂ³ tu perfil. CerrÃƒÂ¡ sesiÃƒÂ³n y volvÃƒÂ© a entrar.');
    await refreshProfile();
  };
  return (
    <ScrollView style={S.screen} contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
      <Text style={S.h1}>CompletÃƒÂ¡ tu perfil</Text>
      <Text style={[S.sub, { marginVertical: 12 }]}>Necesitamos los datos de tu negocio para activar tu cuenta.</Text>
      <ProfileFields d={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
      <Btn title={busy ? 'Guardando...' : 'Guardar'} onPress={save} />
      <Btn kind="ghost" title="Cerrar sesiÃƒÂ³n" onPress={signOut} style={{ marginTop: 10 }} />
    </ScrollView>
  );
}

/* ---------- Login / registro ---------- */
export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [d, setD] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);

  if (!cloudConfigured) {
    return <Centered><Text style={S.h2}>Servicio en la nube sin configurar</Text><Text style={[S.sub, { textAlign: 'center', marginTop: 8 }]}>CompletÃƒÂ¡ la configuraciÃƒÂ³n (ver README) y generÃƒÂ¡ la app de nuevo.</Text></Centered>;
  }

  const fail = (title: string, msg: string) => {
    setAuthError(`${title}: ${msg}`);
    notifyAuth(title, msg);
  };

  const login = async () => {
    if (Date.now() < lockUntil) return fail('Demasiados intentos', `EsperÃƒÂ¡ ${Math.ceil((lockUntil - Date.now()) / 1000)} segundos.`);
    if (!isEmail(email) || !pw) return fail('RevisÃƒÂ¡ los datos', 'IngresÃƒÂ¡ tu mail y contraseÃƒÂ±a.');
    setAuthError(null);
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw });
    setBusy(false);
    if (error) {
      const n = fails + 1;
      setFails(n);
      if (n >= 5) { setLockUntil(Date.now() + 60000 * Math.min(n - 4, 5)); }
      return fail('No se pudo ingresar', 'Mail o contraseÃƒÂ±a incorrectos.'); // mensaje genÃƒÂ©rico a propÃƒÂ³sito
    }
    setFails(0);
  };

  const register = async () => {
    if (!isEmail(email)) return fail('RevisÃƒÂ¡ los datos', 'IngresÃƒÂ¡ un mail vÃƒÂ¡lido.');
    const pp = passwordProblem(pw);
    if (pp) return fail('ContraseÃƒÂ±a dÃƒÂ©bil', pp);
    if (pw !== pw2) return fail('RevisÃƒÂ¡ los datos', 'Las contraseÃƒÂ±as no coinciden.');
    const v = validateDraft(d);
    if (v.error) return fail('RevisÃƒÂ¡ los datos', v.error);
    setAuthError(null);
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(), password: pw,
      options: { data: { business_name: d.business.trim(), phone: v.phone, province: v.province, city: d.city.trim() }, emailRedirectTo: authRedirectUrl() },
    });
    setBusy(false);
    if (error) return fail('No se pudo registrar', error.message || 'ProbÃƒÂ¡ con otro mail o revisÃƒÂ¡ los datos.');
    if (!data.session) notifyAuth('RevisÃƒÂ¡ tu mail', 'Te enviamos un enlace para confirmar la cuenta. DespuÃƒÂ©s iniciÃƒÂ¡ sesiÃƒÂ³n.');
  };

  const google = async () => {
    try {
      setAuthError(null);
      const redirectTo = authRedirectUrl();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
      });
      if (error || !data?.url) {
        console.warn('[auth.google.start]', error?.message || error);
        return fail('No se pudo abrir Google', error?.message || 'RevisÃƒÂ¡ la configuraciÃƒÂ³n de Google/Supabase.');
      }
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.assign(data.url);
        return;
      }
      const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo, { showInRecents: true });
      if (res.type !== 'success' || !res.url) {
        if (res.type !== 'cancel' && res.type !== 'dismiss') console.warn('[auth.google.browser]', res);
        return;
      }
      const incoming = res.url;
      const hash = incoming.includes('#') ? incoming.split('#')[1] : '';
      const query = incoming.includes('?') ? incoming.split('?')[1].split('#')[0] : '';
      const frag = new URLSearchParams(hash);
      const qp = new URLSearchParams(query);
      const oauthErr = frag.get('error_description') || qp.get('error_description') || frag.get('error') || qp.get('error');
      if (oauthErr) {
        console.warn('[auth.google.callback]', oauthErr, incoming);
        return fail('No se pudo iniciar sesiÃƒÂ³n con Google', decodeURIComponent(oauthErr.replace(/\+/g, ' ')));
      }
      const at = frag.get('access_token') || qp.get('access_token');
      const rt = frag.get('refresh_token') || qp.get('refresh_token');
      if (at && rt) {
        const { error: setErr } = await supabase.auth.setSession({ access_token: at, refresh_token: rt });
        if (setErr) throw setErr;
        return;
      }
      const code = qp.get('code') || frag.get('code');
      if (code) {
        const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
        if (exErr) throw exErr;
        return;
      }
      console.warn('[auth.google.callback.empty]', incoming);
      fail('No se pudo completar el inicio de sesiÃƒÂ³n', 'Google volviÃƒÂ³ sin sesiÃƒÂ³n. VerificÃƒÂ¡ que la URL de redirecciÃƒÂ³n estÃƒÂ© autorizada en Supabase.');
    } catch (e: any) {
      console.warn('[auth.google]', e?.message || e);
      fail('No se pudo iniciar sesiÃƒÂ³n con Google', e?.message || 'IntentÃƒÂ¡ de nuevo.');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={S.screen} contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
        <Text style={S.h1}>Aesthetic Studio</Text>
        <Text style={[S.sub, { marginTop: 4, marginBottom: 18 }]}>Acceso para administradores</Text>
        <View style={{ flexDirection: 'row' }}>
          <Chip label="Ingresar" active={mode === 'login'} onPress={() => { setAuthError(null); setMode('login'); }} />
          <Chip label="Crear cuenta" active={mode === 'register'} onPress={() => { setAuthError(null); setMode('register'); }} />
        </View>
        <Field label="Mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        <Field label="ContraseÃƒÂ±a" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" />
        {mode === 'register' ? (
          <>
            <Field label="Repetir contraseÃƒÂ±a" value={pw2} onChangeText={setPw2} secureTextEntry autoCapitalize="none" />
            <ProfileFields d={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
          </>
        ) : null}
        <Btn title={busy ? 'Un momento...' : mode === 'login' ? 'Ingresar' : 'Crear cuenta'} onPress={mode === 'login' ? login : register} />
        <Btn kind="ghost" title="Continuar con Google" onPress={google} style={{ marginTop: 10 }} />
        <Text style={[S.small, { marginTop: 16, marginBottom: 8, lineHeight: 19 }]}>
          *Al continuar, declarÃƒÂ¡s haber leÃƒÂ­do y aceptado los{' '}
          <Text style={{ color: C.accent, fontWeight: '600' }} onPress={() => Linking.openURL(`${PANEL_URL}/terms`).catch(() => notifyAuth('No se pudo abrir el enlace'))}>TÃƒÂ©rminos y Condiciones</Text>
          {', la '}
          <Text style={{ color: C.accent, fontWeight: '600' }} onPress={() => Linking.openURL(`${PANEL_URL}/privacy`).catch(() => notifyAuth('No se pudo abrir el enlace'))}>PolÃƒÂ­tica de Privacidad</Text>
          {' y el '}
          <Text style={{ color: C.accent, fontWeight: '600' }} onPress={() => Linking.openURL(`${PANEL_URL}/disclaimer`).catch(() => notifyAuth('No se pudo abrir el enlace'))}>Descargo de Responsabilidad</Text>.
        </Text>
        {authError ? (
          <View style={{ marginTop: 14, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.danger, backgroundColor: C.card }}>
            <Text style={{ color: C.danger, fontSize: 13 }}>{authError}</Text>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}















