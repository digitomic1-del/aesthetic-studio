import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StatusBar, AppState, Platform, Linking, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, Users, Package, Wallet, CalendarClock, Settings as Gear, Lock } from 'lucide-react-native';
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
import SettingsSheet from './src/screens/Settings';
import { PlanFeaturesProvider, usePlanFeatures } from './src/entitlements';
import { AuthProvider, AuthGate, AuthCtx } from './src/auth';
import { RequestsProvider } from './src/requests';
import { initTelemetry, TelemetryBoundary } from './src/telemetry';
import { FeedbackButton } from './src/feedback';
import { startAppCommand, trackAppCommandScreen } from './src/appCommand';
import { startPublicServicesSync } from './src/publicServicesSync';
import { DEV_TOOLS_ENABLED } from './src/buildFlags';
import { useLiveAppSync } from './src/liveSync';
import { supabase } from './src/cloud';
import { createRealtimeChannel } from './src/realtime';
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
  const { adFree } = usePlanFeatures();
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
        cta_text: String((data as any)?.sponsor_cta_text || 'Ver catÃ¡logo'),
        url,
      });
    } catch { setSponsor(null); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    return createRealtimeChannel('app-sponsor-live', (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'apps' }, () => { void load(); })
    ) || undefined;
  }, [load]);

  if (adFree || !sponsor) return null;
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
        <Text style={{ color: C.accent, fontSize: 12, fontWeight: '700' }}>{sponsor.cta_text || 'Ver catÃ¡logo'}</Text>
      </TouchableOpacity>
    </View>
  );
}

type TabKey = 'jobs' | 'clients' | 'supplies' | 'balance' | 'booking';

const TABS: { key: TabKey; label: string; Icon: typeof CalendarDays }[] = [
  { key: 'jobs', label: 'Agenda', Icon: CalendarDays },
  { key: 'clients', label: 'Clientas', Icon: Users },
  { key: 'supplies', label: 'Insumos', Icon: Package },
  { key: 'balance', label: 'Balance', Icon: Wallet },
  { key: 'booking', label: 'Turnos', Icon: CalendarClock },
];

export default function App() {
  const [boundaryReset, setBoundaryReset] = useState(0);
  return (
    <TelemetryBoundary
      key={boundaryReset}
      onReset={() => {
        try {
          const goAgenda = (globalThis as any).__AS_GO_AGENDA__;
          if (typeof goAgenda === 'function') goAgenda();
        } catch (err) {
          console.warn('[app] volver a Agenda desde boundary fallÃ³:', err instanceof Error ? err.message : String(err));
        }
        try { setBoundaryReset((k) => k + 1); } catch (err) { console.warn('[app] reset boundary fallÃ³:', err instanceof Error ? err.message : String(err)); }
      }}
    >
      <SafeAreaProvider>
        <AuthProvider>
          <AuthGate>
            <PlanFeaturesProvider>
              <AuthenticatedApp key={`app-${boundaryReset}`} />
            </PlanFeaturesProvider>
          </AuthGate>
        </AuthProvider>
      </SafeAreaProvider>
    </TelemetryBoundary>
  );
}

function AuthenticatedApp() {
  const { profile } = useContext(AuthCtx);
  const pf = usePlanFeatures();
  const { width } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && width >= 768;
  const [ready, setReady] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [tab, setTab] = useState<TabKey>('jobs');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const handler = () => { setTab('jobs'); };
    try {
      (globalThis as any).__AS_GO_AGENDA__ = handler;
    } catch (err) {
      console.warn('[app] no se pudo registrar handler de Agenda:', err instanceof Error ? err.message : String(err));
    }
    return () => {
      try { if ((globalThis as any).__AS_GO_AGENDA__ === handler) delete (globalThis as any).__AS_GO_AGENDA__; } catch {}
    };
  }, []);
  const visibleTabs = useMemo(() => TABS.filter((t) => pf.mode === 'owner' || t.key !== 'balance'), [pf.mode]);
  const activeTab: TabKey = visibleTabs.some((t) => t.key === tab) ? tab : 'jobs';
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
    initTelemetry();
    if (DEV_TOOLS_ENABLED) startAppCommand();
  }, []);

  useEffect(() => {
    if (!DEV_TOOLS_ENABLED) return;
    trackAppCommandScreen(TABS.find((t) => t.key === activeTab)?.label || 'Tab');
  }, [activeTab]);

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
        <Text style={{ color: C.text, fontSize: 16, fontWeight: '600', marginTop: 16 }}>Aplicando actualizaciÃ³n...</Text>
        <Text style={{ color: C.sub, fontSize: 12, marginTop: 6, textAlign: 'center' }}>La app se reiniciarÃ¡ automÃ¡ticamente con la nueva versiÃ³n.</Text>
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

  const modePill = pf.staffRolesEnabled ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: pf.mode === 'reception' ? C.ok : C.accent, backgroundColor: C.card, alignSelf: isDesktopWeb ? 'flex-start' : 'auto' }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: pf.mode === 'reception' ? C.ok : C.accent }} />
      <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{pf.mode === 'reception' ? 'Modo Recepción' : 'Modo Dueño'}</Text>
    </View>
  ) : null;

  const modeToggle = pf.staffRolesEnabled ? (
    pf.mode === 'owner' ? (
      <TouchableOpacity onPress={pf.enterReception} accessibilityRole="button" accessibilityLabel="Activar Modo Recepción" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, justifyContent: 'center' }}>
        <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>Pasar a Recepción</Text>
      </TouchableOpacity>
    ) : (
      <TouchableOpacity onPress={pf.requestExitReception} accessibilityRole="button" accessibilityLabel="Volver a Modo Dueño con PIN" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, backgroundColor: C.accentDark, borderWidth: 1, borderColor: C.accentDark, justifyContent: 'center' }}>
        <Lock size={13} color="#fff" />
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Dueño (PIN)</Text>
      </TouchableOpacity>
    )
  ) : null;

  const content = (
    <View style={{ flex: 1, minWidth: 0, backgroundColor: C.bg }}>
      <View style={{ flex: 1, width: '100%', maxWidth: isDesktopWeb ? 1480 : undefined, alignSelf: 'center' }}>
        <SponsorBanner />
        <UpdateBanner />
        <NativeUpdateBanner />
        <View style={{ flex: 1 }}>
          {activeTab === 'jobs' && <Jobs />}
          {activeTab === 'clients' && <Clients />}
          {activeTab === 'supplies' && <Supplies />}
          {activeTab === 'balance' && pf.mode === 'owner' && <Balance />}
          {activeTab === 'booking' && <Booking />}
          {DEV_TOOLS_ENABLED ? <SimulationPill /> : null}
          {DEV_TOOLS_ENABLED ? <FeedbackButton /> : null}
        </View>
      </View>
    </View>
  );

  return (
    <DataCtx.Provider value={ctx}>
      <RequestsProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, ...(Platform.OS === 'web' && !isDesktopWeb ? { maxWidth: 680, width: '100%', alignSelf: 'center', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border } : {}) }} edges={['top', 'bottom']}>
          <StatusBar barStyle="light-content" />
          {isDesktopWeb ? (
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <View style={{ width: 260, backgroundColor: C.card, borderRightWidth: 1, borderRightColor: C.border, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 16 }}>
                <View style={{ paddingBottom: 18, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border }}>
                  <Text style={{ color: C.text, fontSize: 18, fontWeight: '700', letterSpacing: 3 }}>AESTHETIC</Text>
                  <Text style={{ color: C.accent, fontSize: 18, fontWeight: '700', letterSpacing: 3, marginTop: 2 }}>STUDIO</Text>
                  <Text style={{ color: C.sub, fontSize: 11, marginTop: 8, letterSpacing: 0.5 }}>Mostrador Web</Text>
                  {DEV_TOOLS_ENABLED ? <View style={{ marginTop: 8 }}><AppModeBadge /></View> : null}
                </View>
                {modePill ? <View style={{ marginBottom: 12 }}>{modePill}</View> : null}
                <View style={{ gap: 6, flex: 1 }}>
                  {visibleTabs.map(({ key, label, Icon }) => {
                    const active = activeTab === key;
                    return (
                      <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={label} onPress={() => setTab(key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12, backgroundColor: active ? 'rgba(216,154,172,0.12)' : 'transparent', borderWidth: 1, borderColor: active ? 'rgba(216,154,172,0.35)' : 'transparent' }}>
                        <Icon size={20} strokeWidth={1.8} color={active ? C.accent : C.sub} />
                        <Text style={{ fontSize: 14, color: active ? C.text : C.sub, fontWeight: active ? '700' : '500' }}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={{ gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.border }}>
                  {modeToggle}
                  <TouchableOpacity onPress={() => setSettingsOpen(true)} accessibilityRole="button" accessibilityLabel="Abrir Ajustes" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border }}>
                    <Gear size={18} strokeWidth={1.8} color={C.text} />
                    <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>Ajustes</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0, backgroundColor: C.bg }}>{content}</View>
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 10 }}>
                <Text style={{ color: C.text, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>AESTHETIC</Text>
                <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>STUDIO</Text>
                {DEV_TOOLS_ENABLED ? <AppModeBadge /> : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, gap: 8 }}>
                {modePill || <View />}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {modeToggle}
                  <TouchableOpacity onPress={() => setSettingsOpen(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Abrir Ajustes" style={{ padding: 6, borderRadius: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border }}>
                    <Gear size={18} strokeWidth={1.8} color={C.text} />
                  </TouchableOpacity>
                </View>
              </View>
              {content}
              <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card, paddingVertical: 8 }}>
                {visibleTabs.map(({ key, label, Icon }) => (
                  <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: activeTab === key }} accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', gap: 3 }} onPress={() => setTab(key)}>
                    <Icon size={22} strokeWidth={1.6} color={activeTab === key ? C.accent : C.sub} />
                    <Text style={{ fontSize: 11, color: activeTab === key ? C.text : C.sub, fontWeight: activeTab === key ? '600' : '400' }}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
          {settingsOpen ? <SettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} /> : null}
        </SafeAreaView>
      </RequestsProvider>
    </DataCtx.Provider>
  );
}

