import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { View, Text, Modal, TouchableOpacity, Alert, Linking, AppState } from 'react-native';
import { Bell, X } from 'lucide-react-native';
import { C, R } from './theme';
import { fmtTime, MONTHS } from './utils';
import { supabase } from './cloud';
import { AuthCtx } from './auth';
import { SITE_URL, SUPABASE_URL } from './config';
import { S, DataCtx, Btn, Sheet } from './ui';
import { Client, JobItem, listClients, listJobs, listServices, saveClient, createJob, updateJob, getJobServiceIds, findScheduleConflict } from './db';
import { enableReminders, scheduleJobReminders } from './notifications';

export interface Req {
  id: string; slot_id: string | null; slot_starts_at: string; client_name: string; contact_type: 'whatsapp' | 'email';
  contact_value: string; services: string[]; catalog_title: string | null; notes: string | null; status: string; created_at: string; manage_token?: string | null;
}
interface RescheduleRow extends Req {
  last_rescheduled_at: string;
  reschedule_notified_at: string | null;
}
interface ReqState { pending: Req[]; openList: () => void; refresh: () => Promise<void> }
export const ReqCtx = createContext<ReqState>({ pending: [], openList: () => {}, refresh: async () => {} });

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const when = (iso: string) => {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()} · ${fmtTime(iso)} hs`;
};

const digits = (v: string) => String(v || '').replace(/\D/g, '');

function findJobForRequest(r: RescheduleRow, jobs: JobItem[], clients: Client[]): JobItem | undefined {
  const direct = jobs.find((j) => j.request_id === r.id && !j.voided);
  if (direct) return direct;
  const name = String(r.client_name || '').trim().toLocaleLowerCase();
  const phone = digits(r.contact_value);
  const phoneIds = new Set(clients.filter((c) => phone.length >= 6 && digits(c.phone).slice(-10) === phone.slice(-10)).map((c) => c.id));
  return jobs.find((j) =>
    (name && String(j.client_name || '').trim().toLocaleLowerCase() === name) ||
    (j.client_id != null && phoneIds.has(j.client_id))
  );
}

function openWhatsApp(phone: string, text: string) {
  const number = digits(phone);
  if (!number) return;
  Linking.openURL(`https://wa.me/${number}?text=${encodeURIComponent(text)}`).catch(() => undefined);
}

function rescheduleMessage(r: RescheduleRow, business: string) {
  return [
    `¡Hola ${r.client_name}!`,
    `Confirmamos la reprogramación de tu turno en ${business}.`,
    '',
    `Nuevo día y horario: ${when(r.slot_starts_at)}.`,
    '',
    'Si necesitás cambiarlo, avisanos. Te esperamos.',
  ].join('\n');
}

async function markRescheduleNotified(r: RescheduleRow, ownerId: string) {
  if (r.manage_token) {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/public-booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reschedule-notified', token: r.manage_token }),
      });
      if (res.ok) return;
    } catch {}
  }
  const { error } = await supabase
    .from('appointment_requests')
    .update({ reschedule_notified_at: new Date().toISOString() })
    .eq('id', r.id)
    .eq('owner', ownerId);
  if (error) return;
}

function confirmationMessage(r: Req, business: string) {
  const d = new Date(r.slot_starts_at);
  const manage = r.manage_token ? `${SITE_URL}/?gestion=${r.manage_token}` : '';
  return [
    `¡Hola ${r.client_name}!`,
    `Tu turno en ${business} quedó confirmado.`,
    '',
    `📅 ${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()}`,
    `🕒 ${fmtTime(r.slot_starts_at)} hs`,
    `✨ ${r.services.join(', ')}`,
    '',
    'Gracias por elegirnos, ¡te esperamos con muchas ganas!',
    manage ? `Podés reprogramar o cancelar desde acá: ${manage}` : 'Si necesitás reprogramar, avisanos con tiempo.',
  ].join('\n');
}

/** Al aceptar: se crea (o reutiliza) la clienta y se agenda el turno pendiente en la Agenda local. */
async function registerLocal(r: Req) {
  try {
    const last10 = r.contact_type === 'whatsapp' ? r.contact_value.slice(-10) : '';
    const clients = await listClients('');
    const found = last10 ? clients.find((c) => c.phone.replace(/\D/g, '').slice(-10) === last10) : clients.find((c) => c.name.toLowerCase() === r.client_name.toLowerCase());
    const clientId = found ? found.id : await saveClient({ name: r.client_name, phone: last10, notes: r.contact_type === 'email' ? `Mail: ${r.contact_value}` : '' });
    const svcs = await listServices();
    const matched = r.services.map((n) => svcs.find((s) => s.name.toLowerCase() === n.toLowerCase())).filter((s): s is NonNullable<typeof s> => !!s);
    const details = [r.catalog_title ? `Diseño elegido: ${r.catalog_title}` : '', r.notes ? `Pedido: ${r.notes}` : '', matched.length < r.services.length ? `Servicios solicitados: ${r.services.join(', ')}` : '']
      .filter(Boolean).join('\n');
    await createJob({ clientId, serviceIds: matched.map((s) => s.id), date: new Date(r.slot_starts_at), photo: null, details, price: matched.reduce((a, s) => a + s.price, 0), scheduled: true, requestId: r.id });
  } catch {}
}

function ReqCard({ r, onAccept, onReject }: { r: Req; onAccept: () => void; onReject: () => void }) {
  return (
    <View style={S.card}>
      <Text style={S.title}>{r.client_name}</Text>
      <Text style={S.sub}>{when(r.slot_starts_at)}</Text>
      <Text style={[S.sub, { marginTop: 6 }]}>Servicios: {r.services.join(', ')}</Text>
      {r.catalog_title ? <Text style={S.sub}>Diseño: {r.catalog_title}</Text> : null}
      {r.notes ? <Text style={S.sub}>Comentarios: {r.notes}</Text> : null}
      <Text style={[S.small, { marginTop: 6 }]}>{r.contact_type === 'whatsapp' ? 'WhatsApp' : 'Mail'}: {r.contact_type === 'whatsapp' ? `+${r.contact_value}` : r.contact_value}</Text>
      <View style={[S.row, { gap: 10, marginTop: 12 }]}>
        <Btn title="Aceptar" onPress={onAccept} style={{ flex: 1 }} />
        <Btn kind="ghost" title="No aceptar" onPress={onReject} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

export function RequestsProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useContext(AuthCtx);
  const { bump } = useContext(DataCtx);
  const [pending, setPending] = useState<Req[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<Req | null>(null);

  const shown = session ? pending : [];
  const business = profile ? profile.business_name : 'el estudio';

  const refresh = useCallback(async (): Promise<void> => {
    if (!session || !profile?.id) return;
    const owner = profile.id;
    const { data } = await supabase.from('appointment_requests').select('*').eq('owner', owner).eq('status', 'pending').order('created_at');
    setPending((data as Req[] | null) ?? []);

    const { data: moved } = await supabase
      .from('appointment_requests')
      .select('*')
      .eq('owner', owner)
      .eq('status', 'accepted')
      .not('last_rescheduled_at', 'is', null)
      .is('reschedule_notified_at', null)
      .order('last_rescheduled_at', { ascending: false })
      .limit(20);
    const changed = ((moved as RescheduleRow[] | null) ?? []).filter((r) => r?.id && r?.slot_starts_at);
    if (!changed.length) return;
    try {
      for (const r of changed) {
        const jobs = await listJobs();
        const clients = await listClients('');
        let job = findJobForRequest(r, jobs, clients);
        if (!job) {
          await registerLocal(r);
          job = findJobForRequest(r, await listJobs(), await listClients(''));
        }
        if (job) {
          const clientId = job.client_id || await saveClient({ name: r.client_name || 'Cliente online', phone: digits(r.contact_value), notes: '' });
          const serviceIds = await getJobServiceIds(job.id);
          const details = [job.details?.trim(), `Reprogramado online: ${when(r.slot_starts_at)}`].filter(Boolean).join(' | ');
          await updateJob({
            id: job.id,
            clientId,
            serviceIds,
            date: new Date(r.slot_starts_at),
            photo: job.photo,
            details,
            price: job.price,
            scheduled: true,
            requestId: r.id,
            ignoreConflict: true,
          });
        }
        await markRescheduleNotified(r, owner);
      }
      if (await enableReminders()) await scheduleJobReminders(await listJobs());
      bump();
      const names = changed.map((r) => `${r.client_name || 'Clienta'}: ${when(r.slot_starts_at)}`).join('\n');
      const wa = changed.find((r) => r.contact_type === 'whatsapp' && digits(r.contact_value));
      const buttons = wa
        ? [
            { text: 'Listo' },
            { text: 'Abrir WhatsApp', onPress: () => openWhatsApp(wa.contact_value, rescheduleMessage(wa, business)) },
          ]
        : [{ text: 'Listo' }];
      Alert.alert('Turno reprogramado', `Se actualizó el turno en la agenda:\n${names}`, buttons);
    } catch {}
  }, [session, profile, bump, business]);

  useEffect(() => {
    const run = () => { void refresh(); };
    run();
    if (!session) return;
    const t = setInterval(run, 30000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [session, refresh]);

  const accept = async (r: Req) => {
    const owner = profile?.id;
    if (!owner) return;
    const conflict = await findScheduleConflict(new Date(r.slot_starts_at));
    if (conflict) {
      return Alert.alert('Horario ocupado', 'Ya tenés un turno agendado en ese horario. Rechazá la solicitud o reprogramá la agenda antes de aceptar.');
    }
    const { error } = await supabase.from('appointment_requests').update({ status: 'accepted' }).eq('id', r.id).eq('owner', owner);
    if (error) return Alert.alert('No se pudo aceptar', 'Probá de nuevo.');
    const { data: manageToken } = profile
      ? await supabase.rpc('create_manage_token', { p_req: r.id, p_owner: profile.id })
      : { data: null };
    await registerLocal(r);
    if (await enableReminders()) await scheduleJobReminders(await listJobs());
    bump();
    setPending((p) => p.filter((x) => x.id !== r.id));
    setListOpen(false);
    setConfirm({ ...r, manage_token: typeof manageToken === 'string' ? manageToken : r.manage_token });
  };
  const reject = (r: Req) => {
    const owner = profile?.id;
    if (!owner) return;
    return Alert.alert('No aceptar el turno', 'El horario vuelve a quedar disponible.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'No aceptar', style: 'destructive', onPress: async () => {
        await supabase.from('appointment_requests').update({ status: 'rejected' }).eq('id', r.id).eq('owner', owner);
        setPending((p) => p.filter((x) => x.id !== r.id));
      } },
    ]);
  };

  const single = !listOpen && !confirm && shown.length === 1 && !dismissed.includes(shown[0].id) ? shown[0] : null;
  const msg = confirm ? confirmationMessage(confirm, business) : '';

  return (
    <ReqCtx.Provider value={{ pending: shown, openList: () => setListOpen(true), refresh }}>
      {children}
      <Modal visible={!!single} transparent animationType="fade" onRequestClose={() => { if (single) setDismissed((d) => [...d, single.id]); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(28,28,30,0.45)', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: C.bg, borderRadius: R, padding: 16 }}>
            <View style={[S.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
              <Text style={S.h2}>Nueva solicitud de turno</Text>
              <TouchableOpacity onPress={() => single && setDismissed((d) => [...d, single.id])} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <X size={22} strokeWidth={1.6} color={C.text} />
              </TouchableOpacity>
            </View>
            {single ? <ReqCard r={single} onAccept={() => accept(single)} onReject={() => reject(single)} /> : null}
          </View>
        </View>
      </Modal>
      <Sheet visible={listOpen} title={`Solicitudes (${shown.length})`} onClose={() => setListOpen(false)}>
        {shown.length ? shown.map((r) => <ReqCard key={r.id} r={r} onAccept={() => accept(r)} onReject={() => reject(r)} />) : <Text style={S.sub}>No hay solicitudes pendientes.</Text>}
      </Sheet>
      <Sheet visible={!!confirm} title="Turno aceptado" onClose={() => setConfirm(null)}>
        {confirm ? (
          <>
            <Text style={[S.sub, { marginBottom: 12 }]}>El turno ya está en tu Agenda. Enviá la confirmación a {confirm.client_name}:</Text>
            <View style={S.card}><Text selectable style={{ color: C.text, lineHeight: 21 }}>{msg}</Text></View>
            {confirm.contact_type === 'whatsapp' ? (
              <Btn title="Enviar por WhatsApp" onPress={() => openWhatsApp(confirm.contact_value, msg)} />
            ) : (
              <Btn title="Enviar por mail" onPress={() => Linking.openURL(`mailto:${confirm.contact_value}?subject=${encodeURIComponent('Tu turno está confirmado')}&body=${encodeURIComponent(msg)}`)} />
            )}
            {confirm.manage_token ? (
              <Btn kind="ghost" title="Abrir enlace de gestión" onPress={() => Linking.openURL(`${SITE_URL}/?gestion=${confirm.manage_token}`).catch(() => Alert.alert('No se pudo abrir el enlace'))} style={{ marginTop: 10 }} />
            ) : null}
            <Btn kind="ghost" title="Listo" onPress={() => setConfirm(null)} style={{ marginTop: 10 }} />
          </>
        ) : null}
      </Sheet>
    </ReqCtx.Provider>
  );
}

export function BellButton() {
  const { pending, openList } = useContext(ReqCtx);
  const { session } = useContext(AuthCtx);
  if (!session) return null;
  return (
    <TouchableOpacity onPress={openList} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Solicitudes de turnos">
      <Bell size={24} strokeWidth={1.6} color={C.text} />
      {pending.length > 0 ? (
        <View style={{ position: 'absolute', top: -6, right: -8, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.accentDark, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{pending.length}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
