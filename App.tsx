import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StatusBar, AppState, Platform, Linking } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, Users, Package, Wallet, CalendarClock } from 'lucide-react-native';
import { getDb, ensureSeed, listJobs } from './src/db';
import { scheduleJobReminders } from './src/notifications';
import { C } from './src/theme';
import { DataCtx } from './src/ui';
import { UpdateBanner, NativeUpdateBanner, useAutoUpdate } from './src/updates';
import Jobs from './src/screens/Jobs';
import Clients from './src/screens/Clients';
import Supplies from './src/screens/Supplies';
import Balance from './src/screens/Balance';
import Booking from './src/screens/Booking';
import { AuthProvider, AuthGate, AuthCtx } from './src/auth';
import { RequestsProvider } from './src/requests';
import { initTelemetry, TelemetryBoundary } from './src/telemetry';
import { FeedbackButton } from './src/feedback';
import { startAppCommand, trackAppCommandScreen } from './src/appCommand';
import { startPublicServicesSync } from './src/publicServicesSync';
import { DEV_TOOLS_ENABLED } from './src/buildFlags';
import { useLiveAppSync } from './src/liveSync';
import { supabase } from './src/cloud';
import * as Updates from 'expo-updates';

type Sponsor = { id: string; title: string; rubro: string; cta_type: string; cta_text: string; url: string } | null;
function normalizeSponsorUrl(raw: string | null | undefined) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return `https://${v}`;
}

function AppModeBadge() {
  const { isEffectiveDev } = useContext(AuthCtx);
  return <Text style={{ color: isEffectiveDev ? C.accent : C.sub, fontSize: 9, fontWeight: '700', letterSpacing: 1 }}>{isEffectiveDev ? 'DEV' : 'USER'}</Text>;
}

function SimulationPill() {
  const { isRealDeveloper, isSimulatingEndUser, setSimulatingEndUser } = useContext(AuthCtx);
  const insets = useSafeAreaInsets();
  if (!isRealDeveloper || !isSimulatingEndUser) return null;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => { void setSimulatingEndUser(false); }}
      style={{ position: 'absolute', left: 14, bottom: insets.bottom + 86, backgroundColor: C.card, borderWidth: 1, borderColor: C.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, elevation: 5, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } }}
    >
      <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>Modo Cliente - Volver a Dev</Text>
    </TouchableOpacity>
  );
}

function SponsorBanner() {
  const [sponsor, setSponsor] = useState<Sponsor>(null);
  const load = useCallback(async () => {
    try {
      const { data } = await supabase.from('apps').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle();
      const url = normalizeSponsorUrl((data as any)?.sponsor_url);
      const enabled = Boolean((data as any)?.sponsor_enabled) && (data as any)?.sponsor_show_in_app !== false && !!url;
      if (!enabled) { setSponsor(null); return; }
      setSponsor({
        id: String((data as any)?.id || ''),
        title: String((data as any)?.sponsor_title || 'Marca aliada'),
        rubro: String((data as any)?.sponsor_rubro || ''),
        cta_type: String((data as any)?.sponsor_cta_type || 'catalogo'),
        cta_text: String((data as any)?.sponsor_cta_text || 'Ver catálogo'),
        url,
      });
    } catch { setSponsor(null); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel('app-sponsor-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'apps' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [load]);

  if (!sponsor) return null;
  return (
    <View style={{ marginHorizontal: 16, marginTop: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, gap: 4 }}>
      <Text style={{ color: C.accent, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 }}>SPONSOR EXCLUSIVO</Text>
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{sponsor.title}</Text>
      <Text style={{ color: C.sub, fontSize: 12 }}>Exclusividad de rubro{sponsor.rubro ? `: ${sponsor.rubro}` : ''}</Text>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={async () => {
          const url = normalizeSponsorUrl(sponsor.url);
          if (!url) return;
          if (sponsor.id) void supabase.rpc('track_sponsor_click', { p_app_id: sponsor.id });
          try {
            if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
            else await Linking.openURL(url);
          } catch {}
        }}
        style={{ alignSelf: 'flex-start', marginTop: 4, borderWidth: 1, borderColor: C.accent, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 }}
      >
        <Text style={{ color: C.accent, fontSize: 12, fontWeight: '700' }}>{sponsor.cta_text || 'Ver catálogo'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const TABS = [
  { label: 'Agenda', Icon: CalendarDays },
  { label: 'Clientas', Icon: Users },
  { label: 'Insumos', Icon: Package },
  { label: 'Balance', Icon: Wallet },
  { label: 'Turnos', Icon: CalendarClock },
];

export default function App() {
  return (
    <TelemetryBoundary>
      <SafeAreaProvider>
        <AuthProvider>
          <AuthGate>
            <AuthenticatedApp />
          </AuthGate>
        </AuthProvider>
      </SafeAreaProvider>
    </TelemetryBoundary>
  );
}

function AuthenticatedApp() {
  const { profile } = useContext(AuthCtx);
  const [ready, setReady] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [tab, setTab] = useState(0);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);
  const ctx = useMemo(() => ({ tick, bump }), [tick, bump]);

  useAutoUpdate();
  useLiveAppSync({ userId: profile?.id, onData: bump, onServices: bump, onAppointments: bump, onMembership: bump });

  useEffect(() => startPublicServicesSync(profile?.id, bump), [profile?.id, bump]);

  useEffect(() => {
    if (__DEV__) return;
    void (async () => {
      try {
        if (!Updates.isEnabled) return;
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) {
          setIsUpdating(true);
          await Updates.fetchUpdateAsync();
          await Updates.reloadAsync();
        }
      } catch {
        setIsUpdating(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!DEV_TOOLS_ENABLED) return;
    initTelemetry();
    startAppCommand();
  }, []);

  useEffect(() => {
    if (!DEV_TOOLS_ENABLED) return;
    const names = ['Agenda', 'Clientas', 'Insumos', 'Balance', 'Turnos'];
    trackAppCommandScreen(names[tab] || 'Tab');
  }, [tab]);

  useEffect(() => {
    getDb()
      .then(() => ensureSeed())
      .then(async () => {
        await scheduleJobReminders(await listJobs());
        setReady(true);
      })
      .catch(() => setReady(true));
  }, []);

  if (isUpdating) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <ActivityIndicator size="large" color={C.accent} />
        <Text style={{ color: C.text, fontSize: 16, fontWeight: '600', marginTop: 16 }}>Aplicando actualización...</Text>
        <Text style={{ color: C.sub, fontSize: 12, marginTop: 6, textAlign: 'center' }}>La app se reiniciará automáticamente con la nueva versión.</Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.accent} />
      </View>
    );
  }

  return (
    <DataCtx.Provider value={ctx}>
      <RequestsProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, ...(Platform.OS === 'web' ? { maxWidth: 680, width: '100%', alignSelf: 'center', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border } : {}) }} edges={['top', 'bottom']}>
          <StatusBar barStyle="light-content" />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 10 }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>AESTHETIC</Text>
            <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>STUDIO</Text>
            {DEV_TOOLS_ENABLED ? <AppModeBadge /> : null}
          </View>
          <SponsorBanner />
          <UpdateBanner />
          <NativeUpdateBanner />
          <View style={{ flex: 1 }}>
            {tab === 0 && <Jobs />}
            {tab === 1 && <Clients />}
            {tab === 2 && <Supplies />}
            {tab === 3 && <Balance />}
            {tab === 4 && <Booking />}
            {DEV_TOOLS_ENABLED ? <SimulationPill /> : null}
            {DEV_TOOLS_ENABLED ? <FeedbackButton /> : null}
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card, paddingVertical: 8 }}>
            {TABS.map(({ label, Icon }, i) => (
              <TouchableOpacity key={label} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', gap: 3 }} onPress={() => setTab(i)}>
                <Icon size={22} strokeWidth={1.6} color={tab === i ? C.accent : C.sub} />
                <Text style={{ fontSize: 11, color: tab === i ? C.text : C.sub, fontWeight: tab === i ? '600' : '400' }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </SafeAreaView>
      </RequestsProvider>
    </DataCtx.Provider>
  );
}
