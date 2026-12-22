import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import type { Session } from '@supabase/supabase-js';
import { MapPin } from 'lucide-react-native';
import { C } from './theme';
import { supabase, cloudConfigured } from './cloud';
import { SITE_URL } from './config';
import { PROVINCES, normalizeArPhone, provinceFromRegion, isEmail, passwordProblem } from './ar';
import { S, Btn, Field, Chip, Sheet } from './ui';
import { checkAppAccess, type AppAccess } from './access';
import { syncCloudBackup } from './cloudBackup';
import { createMembershipCheckout, ensureMembershipRow, fetchMembership, membershipAllowed, membershipReason, subscribeMembership, type AppMembership } from './membership';
import { applyAccountIsolation, SIM_END_USER_KEY } from './accountIsolation';

WebBrowser.maybeCompleteAuthSession();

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
  const loadAccess = useCallback(async () => {
    setAccessLoading(true);
    try { setAccess(await checkAppAccess()); }
    catch { setAccess({ ok: true, mode: 'user', access: 'offline' }); }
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
    (async () => {
      try {
        if (cloudConfigured) {
          const { data } = await supabase.auth.getSession();
          if (!alive) return;
          const uid = data.session?.user?.id ?? null;
          activeUidRef.current = uid;
          if (uid) {
            try { await applyAccountIsolation(uid); } catch {}
          }
          if (!alive) return;
          if (!data.session) { setMembershipLoading(false); return; }
          setSession(data.session);
          await Promise.all([loadProfile(data.session), loadAccess(), loadMembership(data.session)]);
        } else {
          setMembershipLoading(false);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!alive) return;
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
          if (s) await Promise.all([loadProfile(s), loadAccess(), loadMembership(s)]);
          else setMembershipLoading(false);
        })();
        return;
      }
      if (s) {
        const generation = generationRef.current;
        setTimeout(() => {
          if (alive && generation === generationRef.current) void Promise.all([loadProfile(s), loadAccess(), loadMembership(s)]);
        }, 0);
      } else {
        setProfile(null);
        setAccess(null);
        setMembership(null);
        setMembershipLoading(false);
        setAccessLoading(false);
      }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [loadProfile, loadAccess, loadMembership]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    return subscribeMembership(uid, (m) => setMembership(m));
  }, [session?.user?.id]);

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
    refreshAccess: async () => { await loadAccess(); },
    refreshMembership: async () => { if (session) await loadMembership(session); },
    signOut: async () => {
      const generation = ++generationRef.current;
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

/** Todas las funciones de la app quedan bloqueadas hasta iniciar sesión. */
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
  const { access, refreshAccess, signOut, refreshMembership } = useContext(AuthCtx);
  const [busy, setBusy] = useState<'one_time' | 'recurring' | null>(null);
  const r = detail || access?.reason || access?.access;
  const reason = r === 'session_expired' || r === 'unauthorized' || r === 'missing_session' ? 'Tu sesión venció. Iniciá sesión de nuevo.'
    : r === 'expired' ? 'Tu membresía venció.'
    : r === 'disabled' ? 'Tu acceso está inhabilitado.'
    : r === 'version_blocked' ? 'Necesitás actualizar la app.'
    : r === 'kill_switch' ? 'Servicio bloqueado temporalmente por seguridad.'
    : r === 'pending_payment' ? 'Tu membresía todavía no está activa.'
    : 'No tenés una membresía activa.';
  const canPay = r !== 'session_expired' && r !== 'unauthorized' && r !== 'missing_session' && r !== 'version_blocked' && r !== 'kill_switch' && r !== 'disabled';
  const pay = async (type: 'one_time' | 'recurring') => {
    try {
      setBusy(type);
      await createMembershipCheckout(type);
    } catch (e: any) {
      Alert.alert('No se pudo iniciar el pago', e?.message || 'Intentá de nuevo.');
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Text style={S.h2}>Activá tu membresía</Text>
      <Text style={[S.sub, { textAlign: 'center', marginTop: 10 }]}>{reason}</Text>
      <Text style={[S.small, { textAlign: 'center', marginTop: 8 }]}>Para usar Aesthetic Studio necesitás una membresía activa.</Text>
      {access?.message ? <Text style={[S.small, { textAlign: 'center', marginTop: 8 }]}>{String(access.message)}</Text> : null}
      {detail ? <Text style={[S.small, { textAlign: 'center', marginTop: 8 }]}>Estado: {detail}</Text> : null}
      {access?.subscription_end ? <Text style={[S.small, { textAlign: 'center', marginTop: 8 }]}>Vence: {new Date(access.subscription_end).toLocaleDateString('es-AR')}</Text> : null}
      {canPay ? <Btn title={busy === 'one_time' ? 'Abriendo pago...' : 'Pagar 1 mes'} onPress={() => void pay('one_time')} disabled={!!busy} style={{ marginTop: 18, alignSelf: 'stretch' }} /> : null}
      {canPay ? <Btn kind="ghost" title={busy === 'recurring' ? 'Abriendo débito...' : 'Suscribirme (débito automático)'} onPress={() => void pay('recurring')} disabled={!!busy} style={{ marginTop: 10, alignSelf: 'stretch' }} /> : null}
      <Btn kind="ghost" title="Ya pagué / Reintentar" onPress={async () => { await refreshAccess(); await refreshMembership(); }} style={{ marginTop: 10, alignSelf: 'stretch' }} />
      <Btn kind="ghost" title="Cerrar sesión" onPress={signOut} style={{ marginTop: 10, alignSelf: 'stretch' }} />
    </View>
  );
}

/* ---------- Datos del negocio (compartido por registro y completar perfil) ---------- */
interface Draft { business: string; province: string; city: string; area: string; number: string }
const emptyDraft: Draft = { business: '', province: '', city: '', area: '', number: '' };

function validateDraft(d: Draft): { error?: string; phone?: string; province?: string } {
  if (d.business.trim().length < 2) return { error: 'Escribí el nombre de tu negocio.' };
  const province = PROVINCES.find((p) => p.name === d.province.trim())?.name;
  if (!province) return { error: 'Elegí tu provincia de la lista.' };
  const phone = normalizeArPhone(d.number);
  if (!phone) return { error: 'Celular inválido. Ingresá tu número con código de área, ej: 381 4123456.' };
  return { phone, province };
}

function ProfileFields({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const [pick, setPick] = useState(false);
  const useLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return Alert.alert('Sin permiso', 'Podés elegir tu provincia a mano.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [g] = await Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      if (!g || g.isoCountryCode !== 'AR') return Alert.alert('Ubicación fuera de Argentina', 'Esta app es para negocios de Argentina. Elegí tu provincia a mano.');
      const prov = provinceFromRegion(g.region, g.city);
      if (!prov) return Alert.alert('No pudimos detectar la provincia', 'Elegila a mano.');
      const hint = PROVINCES.find((p) => p.name === prov);
      set({ province: prov, city: d.city || g.city || g.subregion || '', area: d.area || (hint ? hint.area : ''), number: d.number });
    } catch {
      Alert.alert('No se pudo obtener la ubicación', 'Elegí tu provincia a mano.');
    }
  };
  return (
    <>
      <Field label="Nombre del negocio" value={d.business} onChangeText={(v) => set({ business: v.slice(0, 80) })} />
      <Text style={S.label}>Provincia</Text>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
        <Btn kind="ghost" title={d.province || 'Elegir provincia'} onPress={() => setPick(true)} style={{ flex: 1 }} />
        <Btn kind="ghost" title="Mi ubicación" icon={<MapPin size={16} color={C.text} />} onPress={useLocation} />
      </View>
      <Field label="Localidad" value={d.city} onChangeText={(v) => set({ city: v.slice(0, 80) })} />
      <Field label="Celular (con código de área, sin 0 ni 15)" value={d.number} onChangeText={(v) => set({ number: v.replace(/[^\d\s-]/g, '').slice(0, 16) })} keyboardType="phone-pad" placeholder="Ej: 381 4123456" />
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
    if (v.error || !profile) return Alert.alert('Revisá los datos', v.error);
    setBusy(true);
    const { data, error } = await supabase
      .from('profiles')
      .update({ business_name: d.business.trim(), phone: v.phone, province: v.province, city: d.city.trim() || null })
      .eq('id', profile.id)
      .select('id')
      .maybeSingle();
    setBusy(false);
    if (error) return Alert.alert('No se pudo guardar', `${error.message || 'Probá de nuevo.'}\n\nProvincia: ${v.province || '-'}\nCelular: ${v.phone || '-'}`);
    if (!data) return Alert.alert('No se pudo guardar', 'No se encontró tu perfil. Cerrá sesión y volvé a entrar.');
    await refreshProfile();
  };
  return (
    <ScrollView style={S.screen} contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
      <Text style={S.h1}>Completá tu perfil</Text>
      <Text style={[S.sub, { marginVertical: 12 }]}>Necesitamos los datos de tu negocio para activar tu cuenta.</Text>
      <ProfileFields d={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
      <Btn title={busy ? 'Guardando...' : 'Guardar'} onPress={save} />
      <Btn kind="ghost" title="Cerrar sesión" onPress={signOut} style={{ marginTop: 10 }} />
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

  if (!cloudConfigured) {
    return <Centered><Text style={S.h2}>Servicio en la nube sin configurar</Text><Text style={[S.sub, { textAlign: 'center', marginTop: 8 }]}>Completá la configuración (ver README) y generá la app de nuevo.</Text></Centered>;
  }

  const login = async () => {
    if (Date.now() < lockUntil) return Alert.alert('Demasiados intentos', `Esperá ${Math.ceil((lockUntil - Date.now()) / 1000)} segundos.`);
    if (!isEmail(email) || !pw) return Alert.alert('Revisá los datos', 'Ingresá tu mail y contraseña.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw });
    setBusy(false);
    if (error) {
      const n = fails + 1;
      setFails(n);
      if (n >= 5) { setLockUntil(Date.now() + 60000 * Math.min(n - 4, 5)); }
      return Alert.alert('No se pudo ingresar', 'Mail o contraseña incorrectos.'); // mensaje genérico a propósito
    }
    setFails(0);
  };

  const register = async () => {
    if (!isEmail(email)) return Alert.alert('Revisá los datos', 'Ingresá un mail válido.');
    const pp = passwordProblem(pw);
    if (pp) return Alert.alert('Contraseña débil', pp);
    if (pw !== pw2) return Alert.alert('Revisá los datos', 'Las contraseñas no coinciden.');
    const v = validateDraft(d);
    if (v.error) return Alert.alert('Revisá los datos', v.error);
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(), password: pw,
      options: { data: { business_name: d.business.trim(), phone: v.phone, province: v.province, city: d.city.trim() } },
    });
    setBusy(false);
    if (error) return Alert.alert('No se pudo registrar', 'Probá con otro mail o revisá los datos.');
    if (!data.session) Alert.alert('Revisá tu mail', 'Te enviamos un enlace para confirmar la cuenta. Después iniciá sesión.');
  };

  const google = async () => {
    try {
      const redirectTo = Linking.createURL('auth-callback');
      const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
      if (error || !data.url) return Alert.alert('No se pudo abrir Google');
      const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (res.type !== 'success') return;
      const frag = new URLSearchParams(res.url.split('#')[1] || '');
      const at = frag.get('access_token'); const rt = frag.get('refresh_token');
      if (at && rt) { await supabase.auth.setSession({ access_token: at, refresh_token: rt }); return; }
      const code = new URLSearchParams(res.url.split('?')[1] || '').get('code');
      if (code) await supabase.auth.exchangeCodeForSession(code);
    } catch {
      Alert.alert('No se pudo iniciar sesión con Google');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={S.screen} contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
        <Text style={S.h1}>Aesthetic Studio</Text>
        <Text style={[S.sub, { marginTop: 4, marginBottom: 18 }]}>Acceso para administradores</Text>
        <View style={{ flexDirection: 'row' }}>
          <Chip label="Ingresar" active={mode === 'login'} onPress={() => setMode('login')} />
          <Chip label="Crear cuenta" active={mode === 'register'} onPress={() => setMode('register')} />
        </View>
        <Field label="Mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        <Field label="Contraseña" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" />
        {mode === 'register' ? (
          <>
            <Field label="Repetir contraseña" value={pw2} onChangeText={setPw2} secureTextEntry autoCapitalize="none" />
            <ProfileFields d={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
            <Text style={[S.small, { marginBottom: 10 }]}>
              Al crear tu cuenta aceptás los{' '}
              <Text style={{ color: C.accent, fontWeight: '600' }} onPress={() => Linking.openURL(`${SITE_URL}/terminos.html`).catch(() => Alert.alert('No se pudo abrir el enlace'))}>Términos del Servicio</Text>
              {' '}y la{' '}
              <Text style={{ color: C.accent, fontWeight: '600' }} onPress={() => Linking.openURL(`${SITE_URL}/privacidad.html`).catch(() => Alert.alert('No se pudo abrir el enlace'))}>Política de Privacidad</Text>.
            </Text>
          </>
        ) : null}
        <Btn title={busy ? 'Un momento...' : mode === 'login' ? 'Ingresar' : 'Crear cuenta'} onPress={mode === 'login' ? login : register} />
        <Btn kind="ghost" title="Continuar con Google" onPress={google} style={{ marginTop: 10 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}








