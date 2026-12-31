import React, { useContext, useEffect, useState } from 'react';
import { Text, Alert, View, Linking, Switch } from 'react-native';
import { C } from '../theme';
import * as Updates from 'expo-updates';
import * as Clipboard from 'expo-clipboard';
import { S, DataCtx, Btn, Sheet, Chip, Field } from '../ui';
import { AuthCtx } from '../auth';
import { resetAll, exportData, importData, getReminderHours, saveReminderHours, listJobs, listStaff, saveStaff, deleteStaff, markStaffSynced } from '../db';
import { enableReminders, scheduleJobReminders } from '../notifications';
import { syncCloudBackup } from '../cloudBackup';
import { checkForUpdate, applyUpdate, checkNativeUpdate, CheckResult } from '../updates';
import { getTelemetrySignal, loadTelemetryPref, setTelemetryEnabled, reportEvent } from '../telemetryCompat';
import { getDeviceId } from '../device';
import { formatArPhone } from '../ar';
import { PANEL_URL } from '../config';
import { DEV_TOOLS_ENABLED } from '../buildFlags';
import { supabase } from '../cloud';
import { createRealtimeChannel } from '../realtime';
import { usePlanFeatures } from '../entitlements';

const MSG: Record<CheckResult, string> = {
  dev: 'Las actualizaciones solo funcionan en la app instalada (no en modo desarrollo).',
  none: 'Ya tenÃƒÂ©s la ÃƒÂºltima versiÃƒÂ³n.',
  available: 'Hay una nueva actualizaciÃƒÂ³n disponible.',
  error: 'No se pudo consultar. RevisÃƒÂ¡ tu conexiÃƒÂ³n a internet.',
};

export default function Settings({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const auth = useContext(AuthCtx);
  const pf = usePlanFeatures();
  const [pinCur, setPinCur] = useState('');
  const [pinNew, setPinNew] = useState('');
  const [pinRep, setPinRep] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [staffLimitMsg, setStaffLimitMsg] = useState('');
  const [res, setRes] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [nativeBusy, setNativeBusy] = useState(false);
  const [diag, setDiag] = useState(true);
  const [reminderHours, setReminderHours] = useState(24);
  const [signalTick, setSignalTick] = useState(0);
  const [referral, setReferral] = useState<{ enabled: boolean; days: number; percent: number }>({ enabled: false, days: 0, percent: 0 });
  const [portal, setPortal] = useState({ address_text: '', google_maps_url: '', instagram_url: '', whatsapp_contact: '', schedule_summary: '', bio_description: '' });
  const [portalBusy, setPortalBusy] = useState(false);
  const [staff, setStaff] = useState<any[]>([]);
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState('');
  const [staffCommission, setStaffCommission] = useState('0');
  const [staffBusy, setStaffBusy] = useState(false);
  const isRealDev = DEV_TOOLS_ENABLED && auth.isRealDeveloper;
  const signal = signalTick >= 0 ? getTelemetrySignal() : null;

  const syncStaffCloud = async (owner: string) => {
    try { const { ensureSupabaseSession } = await import('../cloud'); await ensureSupabaseSession(); } catch {}
    const local = await listStaff();
    const pending = local.filter((s) => !s.synced);
    if (pending.length) {
      const { error } = await supabase.from('studio_staff').upsert(pending.map((s) => ({
        id: s.id, owner, name: s.name, role_label: s.role_label || null,
        commission_percent: Number(s.commission_percent || 0), is_active: Boolean(s.is_active),
      })), { onConflict: 'id' });
      if (!error) {
        for (const s of pending) await markStaffSynced(s.id, s.id);
      }
    }
    const { data: remote } = await supabase.from('studio_staff').select('*').eq('owner', owner);
    if (remote?.length) {
      for (const r of remote as any[]) {
        if (local.some((s) => s.id === r.id && s.synced)) continue;
        await saveStaff({ id: r.id, name: String(r.name || ''), role_label: String(r.role_label || ''), commission_percent: Number(r.commission_percent || 0), is_active: r.is_active !== false, cloudId: r.id, synced: 1 });
      }
    }
    setStaff(await listStaff());
  };

  useEffect(() => {
    if (!visible) return;
    loadTelemetryPref().then(setDiag).catch((err) => { console.warn('[settings] loadTelemetryPref fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
    getReminderHours().then(setReminderHours).catch((err) => { console.warn('[settings] getReminderHours fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
    listStaff().then((rows) => setStaff(Array.isArray(rows) ? rows : [])).catch((err) => { console.warn('[settings] listStaff fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let off: (() => void) | null = null;
    (async () => {
      try {
        const owner = auth.profile?.id || auth.session?.user?.id || (await supabase.auth.getSession()).data.session?.user?.id || null;
        if (!alive || !owner) return;
        const { ensureDbOwner } = await import('../db');
        await ensureDbOwner(owner).catch((err) => { console.warn('[settings] ensureDbOwner fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
        if (!alive) return;
        void syncStaffCloud(owner).catch((err) => { console.warn('[settings] syncStaffCloud inicial fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
        if (!alive) return;
        off = createRealtimeChannel(`settings-staff-${owner}`, (ch) =>
          ch.on('postgres_changes', { event: '*', schema: 'public', table: 'studio_staff', filter: `owner=eq.${owner}` }, () => {
            if (!alive) return;
            void syncStaffCloud(owner).catch((err) => { console.warn('[settings] syncStaffCloud realtime fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); });
          })
        );
      } catch (err) {
        console.warn('[settings] canal staff no pudo iniciar:', err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { alive = false; try { off?.(); } catch (err) { console.warn('[settings] cleanup staff realtime fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); } };
  }, [visible, auth.profile?.id, auth.session?.user?.id]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const load = async () => {
      try {
        const { data, error } = await supabase.from('apps').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle();
        if (error) throw error;
        if (!alive) return;
        setReferral({ enabled: Boolean((data as any)?.referral_enabled), days: Number((data as any)?.referral_reward_days || 0), percent: Number((data as any)?.referral_reward_percent || 0) });
      } catch (err) {
        console.warn('[settings] load referral fallÃƒÂ³:', err instanceof Error ? err.message : String(err));
      }
    };
    void load();
    const off = createRealtimeChannel(`settings-app-${auth.profile?.id || 'anon'}`, (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'apps' }, () => { if (alive) void load(); })
    );
    return () => { alive = false; try { off?.(); } catch (err) { console.warn('[settings] cleanup app realtime fallÃƒÂ³:', err instanceof Error ? err.message : String(err)); } };
  }, [visible, auth.profile?.id]);

  const settingsUid = auth.profile?.id;
  useEffect(() => {
    if (!visible || !settingsUid) return;
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.from('booking_settings').select('address_text,google_maps_url,instagram_url,whatsapp_contact,schedule_summary,bio_description').eq('owner', settingsUid).maybeSingle();
        if (error) throw error;
        if (!alive || !data) return;
        setPortal({
          address_text: String((data as any).address_text || ''),
          google_maps_url: String((data as any).google_maps_url || ''),
          instagram_url: String((data as any).instagram_url || ''),
          whatsapp_contact: String((data as any).whatsapp_contact || ''),
          schedule_summary: String((data as any).schedule_summary || ''),
          bio_description: String((data as any).bio_description || ''),
        });
      } catch (err) {
        console.warn('[settings] cargar portal fallÃƒÂ³:', err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { alive = false; };
  }, [visible, settingsUid]);

  const refreshSignal = () => setSignalTick((n) => n + 1);

  const check = async () => {
    setBusy(true);
    try {
      const result = await checkForUpdate();
      setRes(result);
      if (result === 'none') {
        Alert.alert('EstÃƒÂ¡s al dÃƒÂ­a', 'Ya tenÃƒÂ©s la ÃƒÂºltima versiÃƒÂ³n instalada.');
      } else if (result === 'available') {
        Alert.alert('ActualizaciÃƒÂ³n encontrada', 'Aplicando mejoras y reiniciando...', [{ text: 'OK' }]);
        await applyUpdate();
      } else if (result === 'dev') {
        Alert.alert('Modo desarrollo', 'Las actualizaciones OTA funcionan en builds de producciÃƒÂ³n.');
      } else {
        Alert.alert('Error', 'No se pudo consultar. RevisÃƒÂ¡ tu conexiÃƒÂ³n a internet.');
      }
    } catch {
      Alert.alert('Error', 'No se pudo consultar la actualizaciÃƒÂ³n.');
    } finally {
      setBusy(false);
    }
  };
  const checkNative = async () => {
    setNativeBusy(true);
    const n = await checkNativeUpdate();
    setNativeBusy(false);
    if (!n) return Alert.alert('EstÃƒÂ¡s al dÃƒÂ­a', `VersiÃƒÂ³n instalada: ${Updates.runtimeVersion ?? 'Ã¢â‚¬â€'}.`);
    Alert.alert(`VersiÃƒÂ³n ${n.version}`, n.notes || 'Hay una versiÃƒÂ³n nueva disponible.', [
      { text: 'DespuÃƒÂ©s', style: 'cancel' },
      { text: 'Descargar', onPress: () => Linking.openURL(n.apkUrl).catch(() => Alert.alert('No se pudo abrir el enlace')) },
    ]);
  };
  const wipe = () =>
    Alert.alert('Borrar todos los datos', 'Se eliminan clientas, trabajos, fotos, insumos y servicios (incluidos los de ejemplo). No se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar todo', style: 'destructive', onPress: async () => { await resetAll(); bump(); onClose(); } },
    ]);
  const openLegal = (path: string) => Linking.openURL(`${PANEL_URL}/${path}`).catch(() => Alert.alert('No se pudo abrir', 'RevisÃƒÂ¡ tu conexiÃƒÂ³n e intentÃƒÂ¡ de nuevo.'));
  const exportBackup = async () => {
    try {
      const text = await exportData();
      await Clipboard.setStringAsync(text);
      Alert.alert('Backup copiado', `Se copiÃƒÂ³ el respaldo (${(text.length / 1024).toFixed(1)} KB) al portapapeles. Pegalo en un lugar seguro (mail, notas, etc.).`);
    } catch (e) {
      Alert.alert('No se pudo exportar', e instanceof Error ? e.message : 'ProbÃƒÂ¡ de nuevo.');
    }
  };
  const importBackup = () =>
    Alert.alert('Restaurar desde el portapapeles', 'Se reemplazan TODOS los datos actuales por los del backup copiado. No se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Restaurar', style: 'destructive', onPress: async () => {
        try {
          const text = await Clipboard.getStringAsync();
          if (!text.trim()) return Alert.alert('Portapapeles vacÃƒÂ­o', 'CopiÃƒÂ¡ primero un backup generado con Exportar.');
          const r = await importData(text);
          bump();
          onClose();
          Alert.alert('Restaurado', `${r.clients} clientas y ${r.jobs} trabajos importados.`);
        } catch (e) {
          Alert.alert('No se pudo restaurar', e instanceof Error ? e.message : 'ProbÃƒÂ¡ de nuevo.');
        }
      } },
    ]);

  return (
    <Sheet visible={visible} title="Ajustes" onClose={onClose}>
      <View style={S.card}>
        <Text style={S.title}>Cuenta</Text>
        {auth.session ? (
          <>
            <Text style={[S.sub, { marginVertical: 8 }]}>{auth.profile ? auth.profile.business_name : ''}{'\n'}{auth.session.user.email}{'\n'}{auth.profile?.phone ? formatArPhone(auth.profile.phone) : 'Sin celular cargado'}</Text>
            {!pf.isReception ? (
              <Btn kind="ghost" title="Sincronizar datos ahora" onPress={async () => {
                if (!auth.profile?.id) return;
                const r = await syncCloudBackup(auth.profile.id).catch((e: unknown) => ({ reason: e instanceof Error ? e.message : 'error' } as any));
                if ((r as any).pulled) { bump(); Alert.alert('Datos restaurados', 'Se descargaron tus datos desde la nube.'); }
                else if ((r as any).pushed) Alert.alert('Datos guardados', 'Se guardÃƒÂ³ una copia de tus datos en la nube.');
                else Alert.alert('SincronizaciÃƒÂ³n', (r as any).reason ? 'No se pudo sincronizar: ' + (r as any).reason : 'No habÃƒÂ­a cambios para sincronizar.');
              }} />
            ) : null}
            <Btn kind="ghost" title="Cerrar sesiÃƒÂ³n" onPress={async () => { await pf.clearReceptionOnSignOut(); await auth.signOut(); onClose(); }} style={{ marginTop: 10 }} />
            {pf.isReception ? <Text style={[S.small, { marginTop: 8 }]}>Modo RecepciÃƒÂ³n activo. Al cerrar sesiÃƒÂ³n, el DueÃƒÂ±o puede volver a entrar con su cuenta (Google o email) en Modo DueÃƒÂ±o aunque haya olvidado el PIN.</Text> : null}
          </>
        ) : (
          <Text style={[S.sub, { marginTop: 8 }]}>IniciÃƒÂ¡ sesiÃƒÂ³n para habilitar todas las funciones de la app.</Text>
        )}
      </View>
      {pf.staffRolesEnabled && !pf.isReception ? (
        <View style={S.card}>
          <Text style={S.title}>PIN del DueÃƒÂ±o y Modo RecepciÃƒÂ³n</Text>
          <Text style={[S.sub, { marginTop: 8, marginBottom: 10, lineHeight: 19 }]}>
            {pf.hasOwnerPin
              ? 'TenÃƒÂ©s un PIN configurado. Cambialo cuando quieras o pasÃƒÂ¡ al Modo RecepciÃƒÂ³n para delegar agenda, cobros y fichas sin exponer balances ni costos.'
              : 'TodavÃƒÂ­a no configuraste un PIN. Definilo ahora (4 a 6 dÃƒÂ­gitos) para poder activar el Modo RecepciÃƒÂ³n de forma segura.'}
          </Text>
          {pf.hasOwnerPin ? <Field label="PIN actual" value={pinCur} onChangeText={setPinCur} keyboardType="number-pad" secureTextEntry maxLength={6} /> : null}
          <Field label="Nuevo PIN (4 a 6 dÃƒÂ­gitos)" value={pinNew} onChangeText={setPinNew} keyboardType="number-pad" secureTextEntry maxLength={6} />
          <Field label="Repetir nuevo PIN" value={pinRep} onChangeText={setPinRep} keyboardType="number-pad" secureTextEntry maxLength={6} />
          {pinFeedback ? <Text style={{ color: pinFeedback.ok ? C.ok : C.danger, marginBottom: 10, fontSize: 13 }}>{pinFeedback.text}</Text> : null}
          <Btn title={pinSaving ? 'Guardando...' : pf.hasOwnerPin ? 'Cambiar PIN del DueÃƒÂ±o' : 'Guardar PIN del DueÃƒÂ±o'} disabled={pinSaving} onPress={async () => {
            if (pinSaving) return;
            setPinFeedback(null);
            if (!/^\d{4,6}$/.test(pinNew.trim())) { setPinFeedback({ ok: false, text: 'El PIN nuevo debe tener entre 4 y 6 dÃƒÂ­gitos.' }); return; }
            if (pinNew.trim() !== pinRep.trim()) { setPinFeedback({ ok: false, text: 'La repeticiÃƒÂ³n del PIN no coincide.' }); return; }
            if (pf.hasOwnerPin && !pinCur.trim()) { setPinFeedback({ ok: false, text: 'IngresÃƒÂ¡ tu PIN actual.' }); return; }
            setPinSaving(true);
            const r = await pf.saveOwnerPin(pinCur, pinNew);
            setPinSaving(false);
            if (!r.ok) { setPinFeedback({ ok: false, text: r.message || 'No se pudo guardar el PIN.' }); return; }
            setPinCur(''); setPinNew(''); setPinRep('');
            setPinFeedback({ ok: true, text: 'PIN guardado correctamente y cifrado en el servidor.' });
          }} />
          <Btn kind="ghost" title={pf.hasOwnerPin ? 'Activar Modo RecepciÃƒÂ³n ahora' : 'Activar Modo RecepciÃƒÂ³n (te pedirÃƒÂ¡ crear PIN)'} onPress={() => { onClose(); pf.enterReception(); }} style={{ marginTop: 8 }} />
        </View>
      ) : null}
      {!pf.isReception ? (
      <View style={S.card}>
        <Text style={S.title}>Perfil web (link en bio)</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>Estos datos se muestran en tu enlace pÃƒÂºblico /reservar/[slug].</Text>
        <Field label="DescripciÃƒÂ³n breve" value={portal.bio_description} onChangeText={(v) => setPortal((p) => ({ ...p, bio_description: v }))} multiline />
        <Field label="Horarios visibles" value={portal.schedule_summary} onChangeText={(v) => setPortal((p) => ({ ...p, schedule_summary: v }))} placeholder="Ej: Lun a SÃƒÂ¡b 9 a 19" />
        <Field label="DirecciÃƒÂ³n" value={portal.address_text} onChangeText={(v) => setPortal((p) => ({ ...p, address_text: v }))} />
        <Field label="Link de Google Maps" value={portal.google_maps_url} onChangeText={(v) => setPortal((p) => ({ ...p, google_maps_url: v }))} autoCapitalize="none" />
        <Field label="Instagram (URL o @usuario)" value={portal.instagram_url} onChangeText={(v) => setPortal((p) => ({ ...p, instagram_url: v }))} autoCapitalize="none" />
        <Field label="WhatsApp directo" value={portal.whatsapp_contact} onChangeText={(v) => setPortal((p) => ({ ...p, whatsapp_contact: v }))} keyboardType="phone-pad" />
        <Btn kind="ghost" title={portalBusy ? 'Guardando...' : 'Guardar perfil web'} disabled={portalBusy} onPress={async () => {
          if (!auth.profile?.id || portalBusy) return;
          setPortalBusy(true);
          try {
            const payload = {
              owner: auth.profile.id,
              address_text: portal.address_text.trim() || null,
              google_maps_url: portal.google_maps_url.trim() || null,
              instagram_url: portal.instagram_url.trim() || null,
              whatsapp_contact: portal.whatsapp_contact.trim() || null,
              schedule_summary: portal.schedule_summary.trim() || null,
              bio_description: portal.bio_description.trim() || null,
              updated_at: new Date().toISOString(),
            };
            const { error } = await supabase.from('booking_settings').upsert(payload, { onConflict: 'owner' });
            if (error) throw error;
            Alert.alert('Perfil web guardado', 'Tu enlace pÃƒÂºblico ya puede mostrar esta informaciÃƒÂ³n.');
          } catch (e: any) {
            Alert.alert('No se pudo guardar', e?.message || 'IntentÃƒÂ¡ de nuevo.');
          } finally {
            setPortalBusy(false);
          }
        }} />
      </View>
      ) : null}
      {!pf.isReception ? (
      <View style={S.card}>
        <Text style={S.title}>Equipo y comisiones</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>Profesionales del estudio. La comisiÃƒÂ³n se calcula al completar/cobrar un turno asignado.</Text>
        {staff.map((st) => (
          <View key={st.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border }}>
            <View style={[S.row, { justifyContent: 'space-between' }]}>
              <Text style={S.title}>{st.name}{st.is_active ? '' : ' (pausado)'}</Text>
              <Text style={S.small}>{Number(st.commission_percent || 0)}%</Text>
            </View>
            {st.role_label ? <Text style={S.small}>{st.role_label}</Text> : null}
            <View style={[S.row, { gap: 8, marginTop: 6 }]}>
              <Btn kind="ghost" title={st.is_active ? 'Pausar' : 'Activar'} onPress={async () => {
                const nextActive = !st.is_active;
                await saveStaff({ id: st.id, name: st.name, role_label: st.role_label || '', commission_percent: Number(st.commission_percent || 0), is_active: nextActive, cloudId: st.cloud_id, synced: 0 });
                if (auth.profile?.id) await supabase.from('studio_staff').update({ is_active: nextActive }).eq('owner', auth.profile.id).eq('id', st.id);
                if (auth.profile?.id) await syncStaffCloud(auth.profile.id).catch(() => {});
                setStaff(await listStaff());
              }} />
              <Btn kind="danger" title="Quitar" onPress={() => Alert.alert('Quitar profesional', `Se eliminarÃƒÂ¡ "${st.name}". Los turnos previos conservan su nombre.`, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Quitar', style: 'destructive', onPress: async () => {
                await deleteStaff(st.id);
                if (auth.profile?.id) await supabase.from('studio_staff').delete().eq('owner', auth.profile.id).eq('id', st.id);
                setStaff(await listStaff());
              } }])} />
            </View>
          </View>
        ))}
        <View style={{ marginTop: 10 }}>
          <Field label="Nombre del profesional" value={staffName} onChangeText={setStaffName} />
          <Field label="Especialidad / rol (opcional)" value={staffRole} onChangeText={setStaffRole} />
          <Field label="ComisiÃƒÂ³n (%)" value={staffCommission} onChangeText={setStaffCommission} keyboardType="decimal-pad" />
          {staffLimitMsg ? <Text style={{ color: C.danger, fontSize: 13, marginBottom: 8 }}>{staffLimitMsg}</Text> : null}
          <Btn kind="ghost" title={staffBusy ? 'Guardando...' : 'Agregar profesional'} disabled={staffBusy} onPress={async () => {
            if (!staffName.trim() || staffBusy) return;
            setStaffLimitMsg('');
            const activeCount = staff.filter((s) => s.is_active).length;
            if (activeCount >= pf.maxStaff) {
              setStaffLimitMsg(`Tu plan permite hasta ${pf.maxStaff} profesional(es) activo(s). Abrimos opciones para mejorar tu plan.`);
              onClose();
              setTimeout(() => pf.openUpgrade('staff'), 400);
              return;
            }
            setStaffBusy(true);
            try {
              const pct = Math.max(0, Math.min(100, Number(staffCommission.replace(',', '.') || 0)));
              const owner = auth.profile?.id || auth.session?.user?.id || (await supabase.auth.getSession()).data.session?.user?.id || null;
              const { ensureDbOwner } = await import('../db');
              if (owner) await ensureDbOwner(owner);
              const id = await saveStaff({ name: staffName.trim(), role_label: staffRole.trim(), commission_percent: pct, is_active: true });
              if (owner) {
                const { error } = await supabase.from('studio_staff').upsert({ id, owner, name: staffName.trim(), role_label: staffRole.trim() || null, commission_percent: pct, is_active: true }, { onConflict: 'id' });
                if (error) throw error;
                await markStaffSynced(id, id);
              }
              setStaffName(''); setStaffRole(''); setStaffCommission('0');
              setStaff(await listStaff());
            } catch (e: any) {
              Alert.alert('No se pudo guardar', e?.message || 'Intent\u00e1 de nuevo.');
            } finally { setStaffBusy(false); }
          }} />        </View>
      </View>
      ) : null}
      {pf.referralsEnabled && !pf.isReception ? (
      <View style={S.card}>
        <Text style={S.title}>Referidos</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>
          {referral.enabled
            ? (referral.percent > 0 && referral.days === 0
              ? `Programa activo: ${referral.percent}% de descuento para la persona referida.`
              : `Programa activo: ${referral.days || 0} dÃƒÂ­as de membresÃƒÂ­a para quien refiere.`)
            : 'El programa de referidos no estÃƒÂ¡ activo en este momento.'}
        </Text>
      </View>
      ) : null}
      {auth.isRealDeveloper && !pf.isReception ? (
        <View style={S.card}>
          <Text style={S.title}>Vista de desarrollador</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 8 }}>
            <Text style={[S.sub, { flex: 1, marginRight: 12 }]}>Oculta herramientas dev y muestra la app como la ve una clienta.</Text>
            <Switch value={auth.isSimulatingEndUser} onValueChange={(v) => { void auth.setSimulatingEndUser(v); }} />
          </View>
          <Text style={S.small}>Ver app como usuario final</Text>
        </View>
      ) : null}
      <View style={S.card}>
        <Text style={S.title}>Recordatorios de turnos</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>Avisos locales antes de cada turno pendiente. Requiere permiso del celular; si lo activÃƒÂ¡s, tambiÃƒÂ©n se reprograman los turnos ya agendados.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {[2, 6, 12, 24, 48].map((h) => <Chip key={h} label={`${h} h antes`} active={reminderHours === h} onPress={() => { setReminderHours(h); void saveReminderHours(h); void listJobs().then(scheduleJobReminders); }} />)}
        </View>
        <Btn kind="ghost" title="Activar y reprogramar recordatorios" onPress={async () => {
          const ok = await enableReminders();
          if (ok) await scheduleJobReminders(await listJobs());
          Alert.alert(ok ? 'Recordatorios activados' : 'Permiso no concedido', ok ? 'Vas a recibir avisos antes de cada turno pendiente.' : 'PodÃƒÂ©s habilitar notificaciones en los ajustes del celular.');
        }} style={{ marginTop: 10 }} />
      </View>
      <View style={S.card}>
        <Text style={S.title}>Actualizaciones</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>{res ? MSG[res] : 'BuscÃƒÂ¡ si hay una versiÃƒÂ³n nueva publicada.'}</Text>
        {res === 'available' ? (
          <Btn title="Actualizar ahora" onPress={() => applyUpdate().catch(() => Alert.alert('No se pudo actualizar', 'ProbÃƒÂ¡ de nuevo.'))} />
        ) : (
          <Btn kind="ghost" title={busy ? 'Buscando...' : 'Buscar actualizaciones'} onPress={check} />
        )}
        <Text style={[S.small, { marginTop: 10 }]}>Canal: {Updates.channel ?? 'sin canal'} Ã‚Â· VersiÃƒÂ³n: {Updates.runtimeVersion ?? 'Ã¢â‚¬â€'}</Text>
        <Btn kind="ghost" title={nativeBusy ? 'Buscando...' : 'Buscar versiÃƒÂ³n nueva (APK)'} onPress={checkNative} style={{ marginTop: 10 }} />
      </View>
      {isRealDev && !pf.isReception ? (<>
      <View style={S.card}>
        <Text style={S.title}>DiagnÃƒÂ³stico y mejora continua</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 8 }}>
          <Text style={[S.sub, { flex: 1, marginRight: 12 }]}>Enviar errores y sugerencias anÃƒÂ³nimas al panel (solo dev).</Text>
          <Switch value={diag} onValueChange={(v) => { setDiag(v); void setTelemetryEnabled(v); }} />
        </View>
        <Btn kind="ghost" title="Enviar reporte de prueba" onPress={async () => { if (!diag) return Alert.alert('Diagn?stico desactivado', 'Activ? el env?o de diagn?sticos para probar.'); await reportEvent('log', 'Reporte de prueba enviado desde Ajustes.'); refreshSignal(); Alert.alert('Enviado', 'El panel lo recibir? en su pr?ximo chequeo.'); }} />
        <View style={{ marginTop: 10, padding: 10, borderWidth: 1, borderColor: C.border, borderRadius: 10, backgroundColor: C.bg }}>
          <Text style={[S.small, { fontWeight: '600', marginBottom: 4 }]}>Se?al (verificaci?n)</Text>
          <Text style={S.small} selectable>Canal: aesthetic-studio-diag-9d6e2c7b4a1f</Text>
          <Text style={S.small}>?ltimo intento: {signal ? new Date(Number((signal.split(':')[1] || 0))).toLocaleString() : 'sin env?os todav?a'}</Text>
          <Text style={S.small}>Estado: {signal ? 'evento registrado' : 'sin env?os todav?a'}</Text>
        </View>
      </View>
      <View style={S.card}>
        <Text style={S.title}>Modo creador</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>Herramientas internas visibles solo en build dev.</Text>
        <Text style={[S.small, { marginTop: 4 }]}>ID del dispositivo: {getDeviceId() || 'no disponible'}</Text>
      </View>
      </>) : null}
      <View style={S.card}>
        <Text style={S.title}>Legal y privacidad</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>
          Al continuar, declarÃƒÂ¡s haber leÃƒÂ­do y aceptado los TÃƒÂ©rminos y Condiciones, la PolÃƒÂ­tica de Privacidad y el Descargo de Responsabilidad (Ley 25.326 y CÃƒÂ³digo Civil y Comercial de la NaciÃƒÂ³n).{DEV_TOOLS_ENABLED ? ' Los reportes de diagnÃƒÂ³stico son anÃƒÂ³nimos y podÃƒÂ©s desactivarlos arriba.' : ''}
        </Text>
        <Text style={[S.small, { marginBottom: 10, lineHeight: 18 }]}>
          1. Aesthetic Studio es SaaS exclusivo de gestiÃƒÂ³n: no presta servicios estÃƒÂ©ticos ni mÃƒÂ©dicos ni responde por tratamientos, productos o resultados. {'\n'}
          2. Los asistentes IA son orientativos y requieren revisiÃƒÂ³n humana obligatoria. {'\n'}
          3. Cada estudio es Responsable del Tratamiento de datos e imÃƒÂ¡genes de sus clientas (Ley 25.326); no almacenamos datos de tarjetas (Mercado Pago PCI-DSS) y protegemos alias, CBU/CVU y PII con aislamiento, RLS y enmascaramiento. {'\n'}
          4. Responsabilidad limitada al ÃƒÂºltimo perÃƒÂ­odo mensual abonado, indemnidad y jurisdicciÃƒÂ³n de los Tribunales Ordinarios de San Miguel de TucumÃƒÂ¡n, TucumÃƒÂ¡n, Argentina.
        </Text>
        <Btn kind="ghost" title="TÃƒÂ©rminos y condiciones" onPress={() => openLegal('terms')} />
        <Btn kind="ghost" title="PolÃƒÂ­tica de privacidad" onPress={() => openLegal('privacy')} style={{ marginTop: 8 }} />
        <Btn kind="ghost" title="Descargo de responsabilidad" onPress={() => openLegal('disclaimer')} style={{ marginTop: 8 }} />
      </View>
      {!pf.isReception ? (
      <View style={S.card}>
        <Text style={S.title}>Datos</Text>
        <Text style={[S.sub, { marginVertical: 8 }]}>RespaldÃƒÂ¡ clientas, trabajos, insumos y servicios. El backup se copia al portapapeles para guardarlo donde quieras; las fotos no se incluyen.</Text>
        <Btn kind="ghost" title="Exportar datos (copiar backup)" onPress={exportBackup} />
        <Btn kind="ghost" title="Restaurar desde el portapapeles" onPress={importBackup} style={{ marginTop: 8 }} />
        <Text style={[S.sub, { marginTop: 16, marginBottom: 8 }]}>BorrÃƒÂ¡ los datos de ejemplo para empezar de cero.</Text>
        <Btn kind="danger" title="Borrar datos de prueba" onPress={wipe} />
      </View>
      ) : null}
    </Sheet>
  );
}




