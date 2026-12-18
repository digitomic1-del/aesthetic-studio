import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StatusBar } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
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

function AppModeBadge() {
  const { access } = useContext(AuthCtx);
  const dev = access?.mode === 'developer' || access?.role === 'developer';
  return <Text style={{ color: dev ? C.accent : C.sub, fontSize: 9, fontWeight: '700', letterSpacing: 1 }}>{dev ? 'DEV' : 'USER'}</Text>;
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
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState(0);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);
  const ctx = useMemo(() => ({ tick, bump }), [tick, bump]);

  useAutoUpdate();

  useEffect(() => {
    initTelemetry();
    startAppCommand();
  }, []);

  useEffect(() => {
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
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
          <StatusBar barStyle="light-content" />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 10 }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>AESTHETIC</Text>
            <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700', letterSpacing: 3 }}>STUDIO</Text>
            <AppModeBadge />
          </View>
          <UpdateBanner />
          <NativeUpdateBanner />
          <View style={{ flex: 1 }}>
            {tab === 0 && <Jobs />}
            {tab === 1 && <Clients />}
            {tab === 2 && <Supplies />}
            {tab === 3 && <Balance />}
            {tab === 4 && <Booking />}
            <FeedbackButton />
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
