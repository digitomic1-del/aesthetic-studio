import React, { useCallback, useContext, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, Share, Switch, ActivityIndicator, Image, Linking, Platform, AppState } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { toSafeFile } from '../fileUri';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { Plus } from 'lucide-react-native';
import { C } from '../theme';
import { money, num, fmtDT, MONTHS } from '../utils';
import { SITE_URL, SUPABASE_URL } from '../config';
import { supabase } from '../cloud';
import { listServices, ServiceFull, JobItem, getJobServices, listJobsForCatalog, setJobCatalogItem, skipJobCatalog, clearJobCatalogByItem, photoUri, saveService, deleteService } from '../db';
import AuthScreen, { AuthCtx, profileIncomplete, CompleteProfile } from '../auth';
import { BellButton } from '../requests';
import { S, DataCtx, Header, Btn, Field, Chip, Sheet } from '../ui';
import { usePlanFeatures, ModuleGateCard } from '../entitlements';

/* ---------- Enlace y QR ---------- */
function LinkPanel({ readOnly = false }: { readOnly?: boolean }) {
  const { profile, refreshProfile } = useContext(AuthCtx);
  if (!profile) return null;
  const slug = (profile.slug || '').trim();
  const url = slug ? `${SITE_URL}/reservar/${encodeURIComponent(slug)}` : '';
  const rotate = () =>
    Alert.alert('Generar enlace nuevo', 'El enlace y el QR anteriores dejan de funcionar. Tendrás que volver a compartirlos.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Generar', style: 'destructive', onPress: async () => { const { error } = await supabase.rpc('rotate_slug'); if (error) Alert.alert('No se pudo generar'); else await refreshProfile(); } },
    ]);
  const createLink = async () => {
    const { error } = await supabase.rpc('rotate_slug');
    if (error) Alert.alert('No se pudo crear el enlace', 'Probá de nuevo en unos segundos.');
    else await refreshProfile();
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <View style={S.card}>
        <Text style={S.title}>Tu link de turnos</Text>
        {url ? (
          <>
            <View style={{ borderWidth: 1, borderColor: C.accent, borderRadius: 12, padding: 12, marginVertical: 10, backgroundColor: '#FFFFFF' }}>
              <Text selectable style={{ color: '#2A2328', fontSize: 15, fontWeight: '600', textAlign: 'center' }}>{url}</Text>
            </View>
            <View style={{ alignItems: 'center', marginBottom: 6, backgroundColor: '#FFFFFF', padding: 10, borderRadius: 12, alignSelf: 'center' }}>
              <QRCode value={url} size={190} color="#2A2328" backgroundColor="#FFFFFF" />
            </View>
            <Text style={S.small}>Este es el enlace que tus clientas usan para reservar turno. Es único y solo vos lo ves.</Text>
          </>
        ) : (
          <>
            <Text style={[S.sub, { marginVertical: 8 }]}>{readOnly ? 'El enlace público todavía no fue generado. Pedile al Dueño que lo genere desde su Modo Dueño.' : 'Todavía no tenés un enlace público. Generalo para que tus clientas puedan solicitar turnos.'}</Text>
            {!readOnly ? <Btn title="Generar mi link de turnos" onPress={createLink} /> : null}
          </>
        )}
      </View>
      {url ? (
        <>
          <Btn title="Abrir mi página de turnos" onPress={() => Linking.openURL(url).catch(() => Alert.alert('No se pudo abrir el enlace'))} />
          <Btn kind="ghost" title="Copiar enlace" onPress={async () => { await Clipboard.setStringAsync(url); Alert.alert('Enlace copiado'); }} style={{ marginTop: 10 }} />
          <Btn kind="ghost" title="Compartir" onPress={() => Share.share({ message: `Reservá tu turno acá: ${url}` })} style={{ marginTop: 10 }} />
          {!readOnly ? <Btn kind="ghost" title="Generar enlace nuevo" onPress={rotate} style={{ marginTop: 10 }} /> : null}
        </>
      ) : null}
      {readOnly ? <Text style={[S.small, { marginTop: 16, lineHeight: 19 }]}>Estás en Modo Recepción: podés abrir, copiar y compartir el enlace de reserva. Las políticas, señas, Mercado Pago y horarios publicados solo los modifica el Dueño.</Text> : null}
    </ScrollView>
  );
}

/* ---------- Horarios ---------- */
const WD: { label: string; js: number }[] = [
  { label: 'Lun', js: 1 }, { label: 'Mar', js: 2 }, { label: 'Mié', js: 3 }, { label: 'Jue', js: 4 }, { label: 'Vie', js: 5 }, { label: 'Sáb', js: 6 }, { label: 'Dom', js: 0 },
];
interface SlotRow { id: string; starts_at: string; status: string }
const STATUS: Record<string, string> = { open: 'Disponible', requested: 'Solicitado', taken: 'Reservado', closed: 'Cerrado' };

interface BookingSettings {
  slot_minutes: number; deposit_required: boolean; deposit_amount: number | null;
  deposit_details: string | null; cancellation_hours: number; reminder_hours: number;
  notify_whatsapp: boolean; notify_email: boolean;
  deposit_provider: 'manual' | 'mercadopago';
  mp_user_id: string | null;
  reschedule_limit: number;
}
const DEFAULT_BOOKING_SETTINGS: BookingSettings = {
  slot_minutes: 60, deposit_required: false, deposit_amount: null, deposit_details: null,
  cancellation_hours: 24, reminder_hours: 24, notify_whatsapp: true, notify_email: true,
  deposit_provider: 'manual', mp_user_id: null, reschedule_limit: 1,
};

const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/public-booking`;
const MP_RETURN_URL = 'estudiounas://mp-connected';

function SettingsPanel() {
  const { profile } = useContext(AuthCtx);
  const [s, setS] = useState<BookingSettings>(DEFAULT_BOOKING_SETTINGS);
  const [minutes, setMinutes] = useState('60');
  const [amount, setAmount] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = profile?.id;
  const load = useCallback(() => {
    if (!owner) return;
    supabase.from('booking_settings').select('*').eq('owner', owner).maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          supabase.from('booking_settings').select('slot_minutes, deposit_required, deposit_amount, deposit_details, cancellation_hours, reminder_hours, notify_whatsapp, notify_email').eq('owner', owner).maybeSingle()
            .then(({ data: d2 }) => {
              if (!d2) return;
              const row = d2 as Partial<BookingSettings>;
              setS({ ...DEFAULT_BOOKING_SETTINGS, ...(row as any), deposit_amount: row.deposit_amount == null ? null : Number(row.deposit_amount), reschedule_limit: (row as any).reschedule_limit == null ? 1 : Number((row as any).reschedule_limit) });
              setMinutes(String(row.slot_minutes ?? DEFAULT_BOOKING_SETTINGS.slot_minutes));
              setAmount(row.deposit_amount == null ? '' : String(row.deposit_amount));
              setDetails((row.deposit_details as string) ?? '');
            });
          return;
        }
        if (!data) return;
        const row = data as Record<string, unknown>;
        const provider = row.deposit_provider === 'mercadopago' ? 'mercadopago' : 'manual';
        setS({
          ...DEFAULT_BOOKING_SETTINGS,
          ...row as Partial<BookingSettings>,
          deposit_provider: provider,
          deposit_amount: row.deposit_amount == null ? null : Number(row.deposit_amount),
          mp_user_id: typeof row.mp_user_id === 'string' ? row.mp_user_id : null,
          reschedule_limit: row.reschedule_limit == null ? 1 : Number(row.reschedule_limit),
        });
        setMinutes(String((row.slot_minutes as number) ?? DEFAULT_BOOKING_SETTINGS.slot_minutes));
        setAmount(row.deposit_amount == null ? '' : String(row.deposit_amount));
        setDetails((row.deposit_details as string) ?? '');
      });
  }, [owner]);

  useEffect(() => { load(); }, [load]);
  // Refrescar estado MP al volver (deep link nativo o foco web tras OAuth)
  useEffect(() => {
    const onUrl = (url: string | null) => { if (url && url.includes('mp-connected')) void load(); };
    const sub = Linking.addEventListener('url', (ev) => onUrl(ev?.url || null));
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const qp = new URLSearchParams(window.location.search || '');
      if (qp.get('mp_connect')) { void load(); qp.delete('mp_connect'); qp.delete('mp_reason'); const clean = window.location.pathname + (qp.toString() ? '?' + qp.toString() : '') + (window.location.hash || ''); window.history.replaceState({}, '', clean); }
      const onFocus = () => { void load(); };
      window.addEventListener('focus', onFocus);
      return () => { sub.remove(); window.removeEventListener('focus', onFocus); };
    }
    const appSub = AppState.addEventListener('change', (st) => { if (st === 'active') void load(); });
    return () => { sub.remove(); appSub.remove(); };
  }, [load]);
  const mpAction = useCallback(async (action: 'mp-connect' | 'mp-disconnect') => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sesión vencida. Ingresá de nuevo.');
    const r = await fetch(`${FUNCTION_URL}?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ action, platform: Platform.OS === 'web' ? 'web' : 'native', origin: Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://aesthetic-studio-pc.vercel.app' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j as { error?: string }).error || 'No se pudo completar la conexión.');
    return j as { url?: string };
  }, []);

  const connectMp = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      const { url } = await mpAction('mp-connect');
      if (!url) throw new Error('Mercado Pago no devolvió la URL de autorización.');
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.assign(url);
        return;
      }
      const res = await WebBrowser.openAuthSessionAsync(url, MP_RETURN_URL);
      if (res.type === 'success') {
        await load();
        Alert.alert('Cuenta conectada', 'Tu cuenta de Mercado Pago quedó vinculada. Ya podés guardar las políticas.');
      }
    } catch (e) {
      Alert.alert('No se pudo conectar', e instanceof Error ? e.message : 'Revisá tu conexión e intentá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const disconnectMp = async () => {
    if (!profile || busy) return;
    Alert.alert('Desconectar Mercado Pago', 'La seña dejó de cobrarse automáticamente hasta que vuelvas a conectar.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Desconectar', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          await mpAction('mp-disconnect');
          setS((c) => ({ ...c, mp_user_id: null, deposit_provider: 'manual' }));
          Alert.alert('Cuenta desconectada', 'La seña ahora se cobra de forma manual.');
        } catch (e) {
          Alert.alert('No se pudo desconectar', e instanceof Error ? e.message : 'Revisá tu conexión e intentá de nuevo.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  };

  const save = async () => {
    if (!profile) return;
    const m = Math.min(480, Math.max(15, Math.round(num(minutes))));
    const amt = num(amount);
    if (s.deposit_required && s.deposit_provider === 'mercadopago' && amt <= 0) {
      return Alert.alert('Falta el monto', 'Para cobrar la seña por Mercado Pago necesitás un monto mayor a 0.');
    }
    if (s.deposit_required && s.deposit_provider === 'mercadopago' && !s.mp_user_id) {
      return Alert.alert('Falta conectar Mercado Pago', 'Tocá "Conectar Mercado Pago" para vincular tu cuenta. No necesitás pegar ningún token.');
    }
    setBusy(true);
    const payload: Record<string, unknown> = {
      owner: profile.id, slot_minutes: m, deposit_required: s.deposit_required,
      deposit_amount: s.deposit_required && amount.trim() ? amt : null,
      deposit_details: s.deposit_required ? details.trim().slice(0, 300) : null,
      deposit_provider: s.deposit_required ? s.deposit_provider : 'manual',
      cancellation_hours: s.cancellation_hours, reminder_hours: s.reminder_hours,
      reschedule_limit: Math.min(10, Math.max(0, Math.round(Number(s.reschedule_limit) || 0))),
      notify_whatsapp: s.notify_whatsapp, notify_email: s.notify_email,
      updated_at: new Date().toISOString(),
    };
    let { error } = await supabase.from('booking_settings').upsert(payload, { onConflict: 'owner' });
    if (error) {
      const legacy = { owner: profile.id, slot_minutes: m, deposit_required: s.deposit_required, deposit_amount: s.deposit_required && amount.trim() ? amt : null, deposit_details: s.deposit_required ? details.trim().slice(0, 300) : null, cancellation_hours: s.cancellation_hours, reminder_hours: s.reminder_hours, reschedule_limit: Math.min(10, Math.max(0, Math.round(Number(s.reschedule_limit) || 0))), notify_whatsapp: s.notify_whatsapp, notify_email: s.notify_email, updated_at: new Date().toISOString() };
      const r2 = await supabase.from('booking_settings').upsert(legacy, { onConflict: 'owner' });
      error = r2.error;
    }
    setBusy(false);
    if (error) return Alert.alert('No se pudo guardar', error.message || 'Revisá la conexión e intentá de nuevo.');
    setMinutes(String(m));
    Alert.alert('Políticas guardadas', 'La página pública ya usa estas condiciones.');
  };
  const toggle = (key: keyof BookingSettings, value: boolean) => setS((c) => ({ ...c, [key]: value }));
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <View style={S.card}>
        <Text style={S.title}>Duración y seña</Text>
        <Text style={[S.small, { marginVertical: 8 }]}>Estas reglas se muestran en tu página pública y en el enlace de gestión que recibe cada clienta.</Text>
        <Field label="Duración de cada turno (minutos)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
        <View style={[S.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
          <Text style={S.sub}>Pedir seña</Text>
          <Switch value={s.deposit_required} onValueChange={(v) => toggle('deposit_required', v)} trackColor={{ true: C.accent, false: C.border }} thumbColor="#fff" />
        </View>
                {s.deposit_required ? (
          <>
            <Field label="Monto de la seña ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            <Text style={[S.label, { marginTop: 6 }]}>Medio de cobro de la seña</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {([
                ['mercadopago', 'Mercado Pago (recomendado)'],
                ['manual', 'Alias/efectivo (manual)'],
              ] as const).map(([id, label]) => (
                <Chip key={id} label={label} active={s.deposit_provider === id} onPress={() => setS((c) => ({ ...c, deposit_provider: id }))} />
              ))}
            </View>
            <Text style={[S.small, { marginBottom: 8 }]}>Con Mercado Pago la seña se confirma sola y el turno se reserva al instante. Alias/efectivo no se verifica automáticamente.</Text>
            {s.deposit_provider === 'mercadopago' ? (
              <View style={{ marginBottom: 8 }}>
                <Text style={[S.small, { marginBottom: 8 }]}>{s.mp_user_id ? 'Cuenta Mercado Pago conectada.' : 'Sin cuenta conectada. Conectala para cobrar señas automáticamente.'}</Text>
                <Btn kind={s.mp_user_id ? 'ghost' : 'primary'} title={s.mp_user_id ? 'Reconectar Mercado Pago' : 'Conectar Mercado Pago'} onPress={connectMp} />
                {s.mp_user_id ? <Btn kind="ghost" title="Desconectar" onPress={disconnectMp} style={{ marginTop: 8 }} /> : null}
              </View>
            ) : null}
            <Field label={s.deposit_provider === 'mercadopago' ? 'Instrucciones extra (opcional)' : 'Cómo pagarla (alias/link/instrucciones)'} value={details} onChangeText={setDetails} multiline />
          </>
        ) : null}
        <Btn title={busy ? 'Guardando...' : 'Guardar políticas'} onPress={save} />
      </View>
      <View style={S.card}>
        <Text style={S.title}>Cancelación</Text>
        <Text style={[S.small, { marginTop: 6 }]}>Anticipación mínima para que la clienta pueda cancelar desde su enlace.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
          {[0, 6, 12, 24, 48].map((h) => <Chip key={h} label={h === 0 ? 'Sin límite' : `${h} h antes`} active={s.cancellation_hours === h} onPress={() => setS((c) => ({ ...c, cancellation_hours: h }))} />)}
        </View>

        <Text style={[S.title, { marginTop: 10 }]}>Reprogramación</Text>
        <Text style={[S.small, { marginTop: 6 }]}>Cantidad máxima de veces que la clienta puede reprogramar el mismo turno.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
          {[0, 1, 2, 3, 5].map((n) => <Chip key={n} label={n === 0 ? 'No permitir' : n === 1 ? '1 vez' : `${n} veces`} active={s.reschedule_limit === n} onPress={() => setS((c) => ({ ...c, reschedule_limit: n }))} />)}
        </View>

        <Text style={[S.title, { marginTop: 10 }]}>Recordatorio</Text>
        <Text style={[S.small, { marginTop: 6 }]}>Anticipación del recordatorio que ve la clienta en la confirmación.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
          {[2, 6, 12, 24, 48].map((h) => <Chip key={h} label={`${h} h antes`} active={s.reminder_hours === h} onPress={() => setS((c) => ({ ...c, reminder_hours: h }))} />)}
        </View>

        <Text style={[S.title, { marginTop: 10 }]}>Avisos al confirmar</Text>
        <View style={[S.row, { justifyContent: 'space-between', marginTop: 10 }]}>
          <Text style={S.sub}>Mostrar opción WhatsApp</Text>
          <Switch value={s.notify_whatsapp} onValueChange={(v) => toggle('notify_whatsapp', v)} trackColor={{ true: C.accent, false: C.border }} thumbColor="#fff" />
        </View>
        <View style={[S.row, { justifyContent: 'space-between', marginTop: 8 }]}>
          <Text style={S.sub}>Mostrar opción mail</Text>
          <Switch value={s.notify_email} onValueChange={(v) => toggle('notify_email', v)} trackColor={{ true: C.accent, false: C.border }} thumbColor="#fff" />
        </View>
      </View>
      <View style={S.card}>
        <Text style={S.title}>Cómo funciona</Text>
        <Text style={[S.sub, { marginTop: 8 }]}>Cada solicitud genera un enlace privado de gestión. Desde ahí la clienta puede reprogramar o cancelar según tus reglas, sin ver datos de otras personas ni acceder a tu app.</Text>
      </View>
    </ScrollView>
  );
}

function SlotsPanel() {
  const { profile } = useContext(AuthCtx);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [times, setTimes] = useState('10:00, 12:00, 15:00, 17:00');
  const [next, setNext] = useState(false);
  const [rows, setRows] = useState<SlotRow[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const owner = profile?.id;
    if (!owner) return;
    supabase.from('slots').select('id, starts_at, status').eq('owner', owner).gte('starts_at', new Date().toISOString()).order('starts_at').limit(120)
      .then(({ data }) => setRows((data as SlotRow[] | null) ?? []));
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  const publish = async () => {
    if (!profile) return;
    const parsed = times.split(',').map((t) => t.trim()).filter(Boolean).map((t) => /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t));
    if (!parsed.length || parsed.some((m) => !m)) return Alert.alert('Horarios inválidos', 'Usá el formato 10:00, 12:30, 15:00.');
    const hm = parsed.map((m) => [Number((m as RegExpExecArray)[1]), Number((m as RegExpExecArray)[2])]);
    const base = new Date();
    const y = base.getFullYear(); const mo = base.getMonth() + (next ? 1 : 0);
    const last = new Date(y, mo + 1, 0).getDate();
    const out: { owner: string; starts_at: string }[] = [];
    for (let d = 1; d <= last; d++) {
      for (const [h, m] of hm) {
        const dt = new Date(y, mo, d, h, m);
        if (days.includes(dt.getDay()) && dt.getTime() > Date.now()) out.push({ owner: profile.id, starts_at: dt.toISOString() });
      }
    }
    if (!out.length) return Alert.alert('No hay horarios para publicar', 'Revisá los días elegidos.');
    setBusy(true);
    for (let i = 0; i < out.length; i += 200) {
      const { error } = await supabase.from('slots').upsert(out.slice(i, i + 200), { onConflict: 'owner,starts_at', ignoreDuplicates: true });
      if (error) { setBusy(false); return Alert.alert('No se pudo publicar', 'Probá de nuevo.'); }
    }
    setBusy(false);
    Alert.alert('Turnos publicados', `${out.length} horarios disponibles en tu enlace.`);
    load();
  };
  const toggle = async (r: SlotRow) => {
    if (!profile) return;
    await supabase.from('slots').update({ status: r.status === 'open' ? 'closed' : 'open' }).eq('id', r.id).eq('owner', profile.id);
    load();
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
      <View style={S.card}>
        <Text style={S.label}>Días de atención</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {WD.map((w) => <Chip key={w.js} label={w.label} active={days.includes(w.js)} onPress={() => setDays((c) => (c.includes(w.js) ? c.filter((x) => x !== w.js) : [...c, w.js]))} />)}
        </View>
        <Field label="Horarios (separados por coma)" value={times} onChangeText={setTimes} />
        <View style={{ flexDirection: 'row' }}>
          <Chip label={MONTHS[new Date().getMonth()]} active={!next} onPress={() => setNext(false)} />
          <Chip label={MONTHS[(new Date().getMonth() + 1) % 12]} active={next} onPress={() => setNext(true)} />
        </View>
        <Btn title={busy ? 'Publicando…' : 'Publicar turnos del mes'} onPress={publish} />
      </View>
      <Text style={[S.title, { marginVertical: 8 }]}>Próximos turnos publicados</Text>
      {rows.map((r) => (
        <View key={r.id} style={[S.card, S.row, { justifyContent: 'space-between', paddingVertical: 10, marginBottom: 8 }]}>
          <View>
            <Text style={{ color: C.text }}>{fmtDT(r.starts_at)} hs</Text>
            <Text style={S.small}>{STATUS[r.status] ?? r.status}</Text>
          </View>
          {r.status === 'open' || r.status === 'closed' ? <Btn kind="ghost" title={r.status === 'open' ? 'Cerrar' : 'Abrir'} onPress={() => toggle(r)} /> : null}
        </View>
      ))}
      {!rows.length ? <Text style={S.sub}>Todavía no publicaste horarios.</Text> : null}
    </ScrollView>
  );
}

/* ---------- Catálogo ---------- */
interface CatRow { id: string; service_name: string; title: string; price: number | null; media_path: string; media_type: 'image' | 'video'; published: boolean; source_job_id: number | null }

function CatalogPanel() {
  const { profile } = useContext(AuthCtx);
  const [rows, setRows] = useState<CatRow[]>([]);
  const [pending, setPending] = useState<JobItem[]>([]);
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState<ServiceFull[]>([]);
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [service, setService] = useState('');
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<JobItem | null>(null);
  const [jobServices, setJobServices] = useState<{ name: string; price: number }[]>([]);
  const [jService, setJService] = useState('');
  const [jTitle, setJTitle] = useState('');
  const [jPrice, setJPrice] = useState('');
  const [jobBusy, setJobBusy] = useState(false);

  const load = useCallback(() => {
    const owner = profile?.id;
    if (!owner) return;
    supabase.from('catalog_items').select('id, service_name, title, price, media_path, media_type, published, source_job_id').eq('owner', owner).order('created_at', { ascending: false })
      .then(({ data }) => setRows((data as CatRow[] | null) ?? []));
  }, [profile?.id]);
  const loadPending = useCallback(() => {
    listJobsForCatalog()
      .then((rows) => setPending(Array.isArray(rows) ? rows : []))
      .catch((err) => { console.warn('[booking] listJobsForCatalog falló:', err instanceof Error ? err.message : String(err)); setPending([]); });
  }, []);
  useEffect(() => {
    load();
    loadPending();
    listServices()
      .then((rows) => setLocal(Array.isArray(rows) ? rows : []))
      .catch((err) => { console.warn('[booking] listServices falló:', err instanceof Error ? err.message : String(err)); setLocal([]); });
  }, [load, loadPending]);
  const pub = (path: string) => supabase.storage.from('catalog').getPublicUrl(path).data.publicUrl;

  const choose = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.7, videoMaxDuration: 30, videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720 });
      if (r.canceled) return;
      const a = r.assets?.[0];
      if (!a?.uri) return;
      if (a.fileSize && a.fileSize > 25 * 1024 * 1024) return Alert.alert('Archivo muy pesado', 'El máximo es 25 MB. Elegí una foto o un video más corto.');
      setAsset(a);
    } catch (err) {
      console.warn('[booking] seleccionar media falló:', err instanceof Error ? err.message : String(err));
      Alert.alert('No se pudo abrir la galería', 'Intentá de nuevo.');
    }
  };

  const save = async () => {
    if (!profile || !asset) return Alert.alert('Elegí una foto o video');
    if (service.trim().length < 2 || !title.trim()) return Alert.alert('Completá el servicio y el título');
    const isVideo = asset.type === 'video';
    const mime = isVideo ? 'video/mp4' : asset.mimeType === 'image/png' ? 'image/png' : asset.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const ext = isVideo ? 'mp4' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const path = `${profile.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    setBusy(true);
    try {
      const buf = await (await fetch(asset.uri)).arrayBuffer();
      const up = await supabase.storage.from('catalog').upload(path, buf, { contentType: mime });
      if (up.error) throw up.error;
      const ins = await supabase.from('catalog_items').insert({ owner: profile.id, service_name: service.trim().slice(0, 80), title: title.trim().slice(0, 80), price: price ? num(price) : null, media_path: path, media_type: isVideo ? 'video' : 'image' });
      if (ins.error) { await supabase.storage.from('catalog').remove([path]); throw ins.error; }
      setOpen(false); setAsset(null); setTitle(''); setPrice(''); setService('');
      load();
    } catch {
      Alert.alert('No se pudo subir', 'Revisá tu conexión y que el archivo pese menos de 25 MB.');
    }
    setBusy(false);
  };

  const openJob = async (j: JobItem) => {
    const svcsRaw = await getJobServices(j.id).catch((err) => { console.warn('[booking] getJobServices falló:', err instanceof Error ? err.message : String(err)); return []; });
    const svcs = Array.isArray(svcsRaw) ? svcsRaw : [];
    const top = svcs.slice().sort((a, b) => (Number(b?.price) || 0) - (Number(a?.price) || 0))[0];
    const base = top?.name ? String(top.name) : String(j.services || '').split(',')[0]?.trim() || '';
    setJob(j);
    setJobServices(svcs);
    setJService(base.slice(0, 80));
    setJTitle((String(j.details || '').trim() || base).slice(0, 80));
    setJPrice(top ? String(Number(top.price) || 0) : j.price ? String(Number(j.price) || 0) : '');
  };

  const pickJobService = (name: string, p: number) => {
    setJService(name);
    setJPrice(String(p));
  };

  const publishJob = async () => {
    if (!profile || !job || !job.photo) return;
    if (jService.trim().length < 2) return Alert.alert('Falta el servicio', 'Elegí o escribí el tipo de servicio.');
    if (!jTitle.trim()) return Alert.alert('Falta el título', 'Escribí un título para el trabajo.');
    setJobBusy(true);
    let path = '';
    try {
      const rawExt = (job.photo.split('.').pop() || 'jpg').toLowerCase();
      const ext = rawExt === 'png' || rawExt === 'webp' ? rawExt : 'jpg';
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const photoFile = toSafeFile(photoUri(job.photo));
      if (!photoFile || !photoFile.exists) throw new Error('La foto ya no está disponible en este dispositivo.');
      const buf = await photoFile.arrayBuffer();
      if (buf.byteLength > 25 * 1024 * 1024) throw new Error('La foto pesa más de 25 MB.');
      path = `${profile.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await supabase.storage.from('catalog').upload(path, buf, { contentType: mime });
      if (up.error) throw up.error;
      const ins = await supabase.from('catalog_items').insert({
        owner: profile.id, service_name: jService.trim().slice(0, 80), title: jTitle.trim().slice(0, 80),
        price: jPrice ? num(jPrice) : null, media_path: path, media_type: 'image', source_job_id: job.id,
      }).select('id').single();
      if (ins.error) {
        await supabase.storage.from('catalog').remove([path]);
        if ((ins.error as { code?: string }).code === '23505') {
          const { data } = await supabase.from('catalog_items').select('id').eq('owner', profile.id).eq('source_job_id', job.id).maybeSingle();
          const existing = (data as { id: string } | null)?.id;
          if (existing) {
            await setJobCatalogItem(job.id, existing);
            setJob(null); setJobBusy(false); load(); loadPending();
            return Alert.alert('Ya estaba publicado', 'El trabajo ya figuraba en tu catálogo.');
          }
        }
        throw ins.error;
      }
      const created = (ins.data as { id: string } | null)?.id;
      if (!created) throw new Error('No se pudo confirmar la publicación.');
      await setJobCatalogItem(job.id, created);
      setJob(null);
      load();
      loadPending();
      Alert.alert('Publicado en el catálogo', 'Tus clientas ya pueden ver este trabajo en tu link de turnos.');
    } catch (e) {
      Alert.alert('No se pudo publicar', e instanceof Error ? e.message : 'Revisá tu conexión e intentá de nuevo.');
    }
    setJobBusy(false);
  };

  const skipJob = (j: JobItem) =>
    Alert.alert('Ocultar de la lista', 'El trabajo no se publica y deja de aparecer acá. La foto sigue en la Agenda.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Ocultar', style: 'destructive', onPress: async () => { await skipJobCatalog(j.id); loadPending(); } },
    ]);

  const setPublished = async (r: CatRow, v: boolean) => {
    if (!profile) return;
    await supabase.from('catalog_items').update({ published: v }).eq('id', r.id).eq('owner', profile.id);
    load();
  };
  const remove = (r: CatRow) =>
    Alert.alert('Eliminar del catálogo', 'Se borra la foto o video de la nube.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: async () => {
        if (!profile) return;
        await supabase.storage.from('catalog').remove([r.media_path]);
        await supabase.from('catalog_items').delete().eq('id', r.id).eq('owner', profile.id);
        if (r.source_job_id) { await clearJobCatalogByItem(r.id); loadPending(); }
        load();
      } },
    ]);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <Btn title="Agregar al catálogo" icon={<Plus size={18} color="#fff" />} onPress={() => setOpen(true)} style={{ marginBottom: 14 }} />
      {pending.length ? (
        <View style={{ marginBottom: 16 }}>
          <Text style={S.title}>Trabajos de la Agenda para publicar</Text>
          <Text style={[S.small, { marginVertical: 8 }]}>Trabajos realizados con foto que todavía no se ven en tu link. Se publica la foto con el servicio que elijas.</Text>
          {pending.map((j) => (
            <View key={j.id} style={[S.card, S.row, { gap: 12 }]}>
              <Image source={{ uri: photoUri(j.photo as string) }} style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: C.border }} />
              <View style={{ flex: 1 }}>
                <Text style={S.title} numberOfLines={1}>{j.services || 'Trabajo'}</Text>
                <Text style={S.sub}>{fmtDT(j.date)}</Text>
                <Text style={S.small}>{money(j.price)}</Text>
                <TouchableOpacity onPress={() => skipJob(j)}><Text style={{ color: C.sub, fontSize: 12, marginTop: 4 }}>Ocultar</Text></TouchableOpacity>
              </View>
              <Btn kind="ghost" title="Publicar" onPress={() => openJob(j)} />
            </View>
          ))}
        </View>
      ) : null}
      <Text style={[S.small, { marginBottom: 10 }]}>Solo lo que agregues acá se muestra a tus clientas. Las fotos de la Agenda se suben únicamente cuando las publicás desde esta pantalla.</Text>
      {rows.map((r) => (
        <View key={r.id} style={[S.card, S.row, { gap: 12 }]}>
          {r.media_type === 'image' ? <Image source={{ uri: pub(r.media_path) }} style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: C.border }} /> : <View style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' }}><Text style={S.small}>Video</Text></View>}
          <View style={{ flex: 1 }}>
            <Text style={S.title}>{r.title}</Text>
            <Text style={S.sub}>{r.service_name}{r.price != null ? ` · ${money(r.price)}` : ''}</Text>
            <TouchableOpacity onPress={() => remove(r)}><Text style={{ color: C.danger, fontSize: 12, marginTop: 4 }}>Eliminar</Text></TouchableOpacity>
          </View>
          <View style={{ alignItems: 'center' }}>
            <Switch value={r.published} onValueChange={(v) => setPublished(r, v)} trackColor={{ true: C.accent, false: C.border }} thumbColor="#fff" />
            <Text style={S.small}>{r.published ? 'Visible' : 'Oculto'}</Text>
          </View>
        </View>
      ))}
      {!rows.length ? <Text style={S.sub}>El catálogo está vacío.</Text> : null}

      <Sheet visible={open} title="Nuevo en el catálogo" onClose={() => setOpen(false)} footer={<Btn title={busy ? 'Subiendo…' : 'Publicar'} onPress={save} />}>
        <Btn kind="ghost" title={asset ? 'Cambiar foto o video' : 'Elegir foto o video'} onPress={choose} style={{ marginBottom: 14 }} />
        {asset && asset.type !== 'video' ? <Image source={{ uri: asset.uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 16, marginBottom: 14 }} /> : null}
        {asset && asset.type === 'video' ? <Text style={[S.sub, { marginBottom: 14 }]}>Video seleccionado.</Text> : null}
        <Text style={S.label}>Servicio</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {local.map((s) => <Chip key={s.id} label={s.name} active={service === s.name} onPress={() => setService(s.name)} />)}
        </View>
        <Field label="Servicio (escribilo o tocá uno de arriba)" value={service} onChangeText={setService} />
        <Field label="Título (ej: Capping rosa pastel)" value={title} onChangeText={setTitle} />
        <Field label="Precio (opcional)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      </Sheet>

      <Sheet visible={!!job} title="Publicar trabajo en el catálogo" onClose={() => setJob(null)} footer={<Btn title={jobBusy ? 'Publicando…' : 'Publicar'} onPress={publishJob} />}>
        {job?.photo ? <Image source={{ uri: photoUri(job.photo) }} style={{ width: '100%', aspectRatio: 1, borderRadius: 16, marginBottom: 14 }} /> : null}
        {job ? <Text style={[S.sub, { marginBottom: 14 }]}>{fmtDT(job.date)} · {money(job.price)}</Text> : null}
        <Text style={S.label}>Tipo de servicio</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {jobServices.map((s, i) => <Chip key={i} label={`${s.name} · ${money(s.price)}`} active={jService === s.name} onPress={() => pickJobService(s.name, s.price)} />)}
        </View>
        <Field label="Servicio (escribilo o tocá uno de arriba)" value={jService} onChangeText={setJService} />
        <Field label="Título (ej: Capping rosa pastel)" value={jTitle} onChangeText={setJTitle} />
        <Field label="Precio (opcional)" value={jPrice} onChangeText={setJPrice} keyboardType="decimal-pad" />
      </Sheet>
    </ScrollView>
  );
}

/* ---------- Servicios publicados ---------- */
function ServicesPanel() {
  const { profile } = useContext(AuthCtx);
  const { tick, bump } = useContext(DataCtx);
  const [rows, setRows] = useState<{ local_id: number; name: string; price: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const load = useCallback(() => {
    void listServices().then((services) => setRows(services.map((s) => ({ local_id: s.id, name: s.name, price: s.price }))));
  }, []);
  useEffect(() => { load(); }, [load, tick]);

  const sync = async () => {
    if (!profile) return;
    setBusy(true);
    const local = (await listServices()).filter((s) => s.name.trim().length >= 2);
    if (local.length) {
      const { error } = await supabase.from('public_services').upsert(local.map((s) => ({ owner: profile.id, local_id: s.id, name: s.name.trim().slice(0, 80), price: s.price })), { onConflict: 'owner,local_id' });
      if (error) { setBusy(false); return Alert.alert('No se pudo sincronizar', error.message || 'Revisá la conexión.'); }
    }
    const ids = local.map((s) => s.id);
    const del = supabase.from('public_services').delete().eq('owner', profile.id);
    const { error: delErr } = await (ids.length ? del.not('local_id', 'in', `(${ids.join(',')})`) : del);
    if (delErr) { setBusy(false); return Alert.alert('No se pudo sincronizar', delErr.message || 'No se pudieron quitar servicios eliminados.'); }
    setBusy(false);
    bump();
    load();
  };

  const startEdit = (r: { local_id: number; name: string; price: number }) => { setEditingId(r.local_id); setName(r.name); setPrice(String(r.price)); };
  const save = async () => {
    if (!profile || !editingId) return;
    const nextName = name.trim();
    const nextPrice = num(price);
    if (nextName.length < 2) return Alert.alert('Falta nombre', 'Ingresá un nombre válido.');
    const local = (await listServices()).find(s => s.id === editingId);
    await saveService({ id: editingId, name: nextName, price: nextPrice }, local?.recipe?.map(r => ({ supply_id: r.supply_id, uses: r.uses })) || []);
    const { error } = await supabase.from('public_services').upsert({ owner: profile.id, local_id: editingId, name: nextName.slice(0, 80), price: nextPrice }, { onConflict: 'owner,local_id' });
    if (error) return Alert.alert('No se pudo guardar', error.message || 'Intentá de nuevo.');
    setEditingId(null); setName(''); setPrice('');
    bump();
    load();
  };
  const remove = (r: { local_id: number; name: string }) => {
    if (!profile) return;
    Alert.alert('Eliminar servicio', `Se eliminará "${r.name}" de la app y de la web de turnos.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: async () => {
        await deleteService(r.local_id);
        const { error } = await supabase.from('public_services').delete().eq('owner', profile.id).eq('local_id', r.local_id);
        if (error) return Alert.alert('No se pudo eliminar en la web', error.message || 'Intentá de nuevo.');
        bump();
        load();
      } },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <Text style={[S.sub, { marginBottom: 12 }]}>Estos servicios y precios se ven en tu link público. Al editar/eliminar se actualiza la web de turnos.</Text>
      <Btn title={busy ? 'Sincronizando...' : 'Sincronizar servicios y precios'} onPress={sync} style={{ marginBottom: 14 }} />
      {editingId ? (
        <View style={[S.card, { marginBottom: 12 }]}>
          <Text style={S.title}>Editar servicio</Text>
          <Field label="Nombre" value={name} onChangeText={setName} />
          <Field label="Precio" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          <View style={[S.row, { gap: 10 }]}>
            <Btn title="Guardar" onPress={save} style={{ flex: 1 }} />
            <Btn kind="ghost" title="Cancelar" onPress={() => { setEditingId(null); setName(''); setPrice(''); }} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
      {rows.map((r) => (
        <View key={r.local_id} style={[S.card, { paddingVertical: 12, marginBottom: 8 }]}> 
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: C.text, flex: 1 }}>{r.name}</Text>
            <Text style={S.amount}>{money(r.price)}</Text>
          </View>
          <View style={[S.row, { gap: 10, marginTop: 10 }]}>
            <Btn kind="ghost" title="Editar" onPress={() => startEdit(r)} style={{ flex: 1 }} />
            <Btn kind="ghost" title="Eliminar" onPress={() => remove(r)} style={{ flex: 1 }} />
          </View>
        </View>
      ))}
      {!rows.length ? <Text style={S.sub}>Todavía no hay servicios publicados.</Text> : null}
    </ScrollView>
  );
}

/* ---------- Pantalla principal ---------- */
export default function Booking() {
  const a = useContext(AuthCtx);
  const pf = usePlanFeatures();
  const [sub, setSub] = useState<'link' | 'slots' | 'catalog' | 'services' | 'settings'>('link');
  const activeSub = pf.isReception ? 'link' : sub;
  if (a.loading) return <View style={[S.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={C.accent} /></View>;
  if (!a.session) return <AuthScreen />;
  if (!a.profile) return <View style={[S.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={C.accent} /></View>;
  if (profileIncomplete(a.profile)) return <CompleteProfile />;
  return (
    <View style={S.screen}>
      <Header title="Turnos online" right={<BellButton />} />
      {!pf.isReception ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20 }}>
          <Chip label="Enlace y QR" active={activeSub === 'link'} onPress={() => setSub('link')} />
          <Chip label="Horarios" active={activeSub === 'slots'} onPress={() => setSub('slots')} />
          <Chip label="Catálogo" active={activeSub === 'catalog'} onPress={() => setSub('catalog')} />
          <Chip label="Servicios" active={activeSub === 'services'} onPress={() => setSub('services')} />
          <Chip label="Políticas" active={activeSub === 'settings'} onPress={() => setSub('settings')} />
        </View>
      ) : null}
      {!pf.onlineBookingEnabled && !( !pf.isReception && (activeSub === 'catalog' || activeSub === 'services') ) ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
          <ModuleGateCard resource="online_booking" />
        </ScrollView>
      ) : (
        <>
          {activeSub === 'link' && <LinkPanel readOnly={pf.isReception} />}
          {activeSub === 'slots' && <SlotsPanel />}
          {activeSub === 'catalog' && <CatalogPanel />}
          {activeSub === 'services' && <ServicesPanel />}
          {activeSub === 'settings' && !pf.isReception && <SettingsPanel />}
        </>
      )}
    </View>
  );
}

