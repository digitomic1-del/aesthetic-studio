import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StatusBar } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CalendarDays, Users, Package, Wallet } from 'lucide-react-native';
import { getDb, ensureSeed } from './src/db';
import { C } from './src/theme';
import { DataCtx } from './src/ui';
import { UpdateBanner } from './src/updates';
import Jobs from './src/screens/Jobs';
import Clients from './src/screens/Clients';
import Supplies from './src/screens/Supplies';
import Balance from './src/screens/Balance';

const TABS = [
  { label: 'Agenda', Icon: CalendarDays },
  { label: 'Clientas', Icon: Users },
  { label: 'Insumos', Icon: Package },
  { label: 'Balance', Icon: Wallet },
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState(0);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);
  const ctx = useMemo(() => ({ tick, bump }), [tick, bump]);

  useEffect(() => {
    getDb()
      .then(() => ensureSeed())
      .then(() => setReady(true))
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
    <SafeAreaProvider>
      <DataCtx.Provider value={ctx}>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
          <StatusBar barStyle="dark-content" />
          <UpdateBanner />
          <View style={{ flex: 1 }}>
            {tab === 0 && <Jobs />}
            {tab === 1 && <Clients />}
            {tab === 2 && <Supplies />}
            {tab === 3 && <Balance />}
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card, paddingVertical: 8 }}>
            {TABS.map(({ label, Icon }, i) => (
              <TouchableOpacity key={label} style={{ flex: 1, alignItems: 'center', gap: 3 }} onPress={() => setTab(i)}>
                <Icon size={22} strokeWidth={1.6} color={tab === i ? C.accent : C.sub} />
                <Text style={{ fontSize: 11, color: tab === i ? C.text : C.sub, fontWeight: tab === i ? '600' : '400' }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </SafeAreaView>
      </DataCtx.Provider>
    </SafeAreaProvider>
  );
}
