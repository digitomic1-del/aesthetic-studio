import React, { useContext, useState } from 'react';
import { Text, Alert, View, Linking } from 'react-native';
import * as Updates from 'expo-updates';
import { S, DataCtx, Btn, Sheet } from '../ui';
import { AuthCtx } from '../auth';
import { resetAll } from '../db';
import { checkForUpdate, applyUpdate, checkNativeUpdate, CheckResult } from '../updates';

const MSG: Record<CheckResult, string> = {
  dev: 'Las actualizaciones solo funcionan en la app instalada (no en modo desarrollo).',
  none: 'Ya tenés la última versión.',
  available: 'Hay una nueva actualización disponible.',
  error: 'No se pudo consultar. Revisá tu conexión a internet.',
};

export default function Settings({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const auth = useContext(AuthCtx);
  const [res, setRes] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [nativeBusy, setNativeBusy] = useState(false);

  const check = async () => {
    setBusy(true);
    setRes(await checkForUpdate());
    setBusy(false);
  };
  const checkNative = async () => {
    setNativeBusy(true);
    const n = await checkNativeUpdate();
    setNativeBusy(false);
    if (!n) return Alert.alert('Estás al día', `Versión instalada: ${Updates.runtimeVersion ?? '—'}.`);
    Alert.alert(`Versión ${n.version}`, n.notes || 'Hay una versión nueva disponible.', [
      { text: 'Después', style: 'cancel' },
      { text: 'Descargar', onPress: () => Linking.openURL(n.apkUrl).catch(() => Alert.alert('No se pudo abrir el enlace')) },
    ]);
  };
  const wipe = () =>
    Alert.alert('Borrar todos los datos', 'Se eliminan clientas, trabajos, fotos, insumos y servicios (incluidos los de ejemplo). No se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar todo', style: 'destructive', onPress: async () => { await resetAll(); bump(); onClose(); } },
    ]);

  return (
    <Sheet visible={visible} title="Ajustes" onClose={onClose}>
      <View style={S.card}>
        <Text style={S.title}>Cuenta</Text>
        {auth.session ? (
          <>
            <Text style={[S.sub, { marginVertical: 8 }]}>{auth.profile ? auth.profile.business_name : ''}{'\n'}{auth.session.user.email}</Text>
            <Btn kind="ghost" title="Cerrar sesión" onPress={async () => { await auth.signOut(); onClose(); }} />
          </>
        ) : (
          <Text style={[S.sub, { marginTop: 8 }]}>Modo sin cuenta. Para recibir turnos online, entrá a la pestaña Turnos y creá tu cuenta.</Text>
        )}
      </View>
      <View style={S.card}>
        <Text style={S.title}>Actualizaciones</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>{res ? MSG[res] : 'Buscá si hay una versión nueva publicada.'}</Text>
        {res === 'available' ? (
          <Btn title="Actualizar ahora" onPress={() => applyUpdate().catch(() => Alert.alert('No se pudo actualizar', 'Probá de nuevo.'))} />
        ) : (
          <Btn kind="ghost" title={busy ? 'Buscando…' : 'Buscar actualizaciones'} onPress={check} />
        )}
        <Text style={[S.small, { marginTop: 10 }]}>Canal: {Updates.channel ?? 'sin canal'} · Versión: {Updates.runtimeVersion ?? '—'}</Text>
        <Btn kind="ghost" title={nativeBusy ? 'Buscando…' : 'Buscar versión nueva (APK)'} onPress={checkNative} style={{ marginTop: 10 }} />
      </View>
      <View style={S.card}>
        <Text style={S.title}>Datos</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>Borrá los datos de ejemplo para empezar de cero.</Text>
        <Btn kind="danger" title="Borrar datos de prueba" onPress={wipe} />
      </View>
    </Sheet>
  );
}
