import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';

import { View, Text, Modal, TouchableOpacity, Alert, Linking, AppState } from 'react-native';

import { Bell, X } from 'lucide-react-native';

import { C, R } from './theme';

import { fmtTime, MONTHS } from './utils';

import { supabase } from './cloud';

import { AuthCtx } from './auth';

import { SITE_URL, SUPABASE_URL } from './config';

import { S, DataCtx, Btn, Sheet } from './ui';

import { Client, JobItem, StaffMember, listClients, listJobs, listServices, listStaff, saveClient, createJob, updateJob, getJobServiceIds, findScheduleConflict } from './db';

import { enableReminders, scheduleJobReminders } from './notifications';

const PANEL_URL = 'https://panel-five-ecru.vercel.app';



export interface Req {

  id: string; slot_id: string | null; slot_starts_at: string; client_name: string; contact_type: 'whatsapp' | 'email';

  contact_value: string; services: string[]; catalog_title: string | null; notes: string | null; status: string; created_at: string; manage_token?: string | null;

  deposit_status?: string | null; approval_status?: string | null;
  deposit_amount?: number | null; staff_id?: string | null; staff_name?: string | null; commission_amount?: number | null;
  booking_code?: string | null; public_slug?: string | null; customer_email?: string | null;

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

  const url = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
  if (typeof window !== 'undefined' && (window as any).open) {
    (window as any).open(url, '_blank');
    return;
  }
  Linking.openURL(url).catch(() => undefined);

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



function confirmationMessage(r: Req, business: string, staffName?: string | null) {
  const d = new Date(r.slot_starts_at);
  const portal = r.public_slug ? `${PANEL_URL}/reservar/${r.public_slug}` : '';
  const manage = r.manage_token ? `${SITE_URL}/?gestion=${r.manage_token}` : portal;
  return [
    `¡Hola ${r.client_name}!`,
    `Tu turno en ${business} qued\u00f3 confirmado.`,
    '',
    `D\u00eda: ${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()}`,
    `Hora: ${fmtTime(r.slot_starts_at)} hs`,
    `Servicio: ${(r.services || []).join(', ') || '-'}`,
    staffName ? `Profesional: ${staffName}` : null,
    r.booking_code ? `C\u00f3digo: ${r.booking_code}` : null,
    '',
    manage ? `Pod\u00e9s ver o gestionar tu turno ac\u00e1: ${manage}` : 'Si necesit\u00e1s reprogramar, avisanos con tiempo.',
    '',
    '¡Gracias por elegirnos, te esperamos!',
  ].filter(Boolean).join('\n');
}

async function registerLocal(r: Req, st?: StaffMember | null) {

  const last10 = r.contact_type === 'whatsapp' ? r.contact_value.slice(-10) : '';

  const clients = await listClients('');

  const found = last10 ? clients.find((c) => c.phone.replace(/\D/g, '').slice(-10) === last10) : clients.find((c) => c.name.toLowerCase() === r.client_name.toLowerCase());

  const clientId = found ? found.id : await saveClient({ name: r.client_name, phone: last10, notes: r.contact_type === 'email' ? `Mail: ${r.contact_value}` : '' });

  const svcs = await listServices();

  const matched = r.services.map((n) => svcs.find((s) => s.name.toLowerCase() === n.toLowerCase())).filter((s): s is NonNullable<typeof s> => !!s);

  const details = [r.catalog_title ? `Diseño elegido: ${r.catalog_title}` : '', r.notes ? `Pedido: ${r.notes}` : '', matched.length < r.services.length ? `Servicios solicitados: ${r.services.join(', ')}` : '']

    .filter(Boolean).join('\n');

  const jobs = await listJobs();

  const existing = jobs.find((j) => j.request_id === r.id && !j.voided);

  if (existing) {

    const serviceIds = await getJobServiceIds(existing.id);

    await updateJob({ id: existing.id, clientId, serviceIds: serviceIds.length ? serviceIds : matched.map((s) => s.id), date: new Date(r.slot_starts_at), photo: existing.photo, details: details || existing.details, price: matched.reduce((a, s) => a + s.price, 0) || existing.price, scheduled: true, requestId: r.id, ignoreConflict: true, staffId: st ? st.id : (r.staff_id ?? null), staffName: st ? st.name : (r.staff_name || ''), commissionPercent: st ? Number(st.commission_percent || 0) : 0 });

    return;

  }

  await createJob({ clientId, serviceIds: matched.map((s) => s.id), date: new Date(r.slot_starts_at), photo: null, details, price: matched.reduce((a, s) => a + s.price, 0), scheduled: true, requestId: r.id, ignoreConflict: true, staffId: st ? st.id : (r.staff_id ?? null), staffName: st ? st.name : (r.staff_name || ''), commissionPercent: st ? Number(st.commission_percent || 0) : 0 });

}



function ReqCard({ r, staff, onAccept, onReject, busy }: { r: Req; staff: StaffMember[]; onAccept: (st?: StaffMember | null) => void; onReject: () => void; busy?: boolean }) {

  const [selStaff, setSelStaff] = useState<string | null>(r.staff_id || null);

  const chosen = staff.find((s) => s.id === selStaff) || null;

  const deposit = String(r.deposit_status || 'none');

  const depositLabel = deposit === 'paid' ? 'Seña pagada' : deposit === 'pending' ? 'Seña pendiente' : null;

  return (

    <View style={S.card}>

      <Text style={S.title}>{r.client_name}</Text>

      <Text style={S.sub}>{when(r.slot_starts_at)}</Text>

      <Text style={[S.sub, { marginTop: 6 }]}>Servicios: {r.services.join(', ')}</Text>

      {r.catalog_title ? <Text style={S.sub}>Diseño: {r.catalog_title}</Text> : null}

      {r.notes ? <Text style={S.sub}>Comentarios: {r.notes}</Text> : null}

      <Text style={[S.small, { marginTop: 6 }]}>{r.contact_type === 'whatsapp' ? 'WhatsApp' : 'Mail'}: {r.contact_type === 'whatsapp' ? `+${r.contact_value}` : r.contact_value}</Text>

      {depositLabel ? <Text style={[S.small, { marginTop: 4, color: deposit === 'paid' ? '#34d399' : C.sub }]}>{depositLabel}</Text> : null}

      <Text style={[S.small, { marginTop: 6 }]}>Profesional asignado: {chosen ? chosen.name : (r.staff_name || 'Sin asignar')}</Text>

      {staff.length ? (

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, gap: 6 }}>

          <TouchableOpacity onPress={() => setSelStaff(null)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: selStaff ? C.border : C.accent, backgroundColor: selStaff ? 'transparent' : C.accent }}><Text style={{ color: selStaff ? C.text : C.bg, fontSize: 12 }}>Sin asignar</Text></TouchableOpacity>

          {staff.map((s) => <TouchableOpacity key={s.id} onPress={() => setSelStaff(s.id)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: selStaff === s.id ? C.accent : C.border, backgroundColor: selStaff === s.id ? C.accent : 'transparent' }}><Text style={{ color: selStaff === s.id ? C.bg : C.text, fontSize: 12 }}>{s.name}</Text></TouchableOpacity>)}

        </View>

      ) : null}

      <View style={[S.row, { gap: 10, marginTop: 12 }]}>

        <Btn title={busy ? 'Aceptando...' : 'Aceptar'} onPress={() => onAccept(chosen)} disabled={!!busy} style={{ flex: 1 }} />

        <Btn kind="ghost" title="No aceptar" onPress={onReject} disabled={!!busy} style={{ flex: 1 }} />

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



  const [busyId, setBusyId] = useState<string | null>(null);

  const [staff, setStaff] = useState<StaffMember[]>([]);



  const shown = session ? pending : [];

  const business = profile ? profile.business_name : 'el estudio';



  const refresh = useCallback(async (): Promise<void> => {

    if (!session || !profile?.id) return;

    const owner = profile.id;

    const { data } = await supabase

      .from('appointment_requests')

      .select('*')

      .eq('owner', owner)

      .in('status', ['pending', 'pending_approval'])

      .order('created_at');

    setPending((data as Req[] | null) ?? []);

    void listStaff(true).then(setStaff).catch(() => {});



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



  const accept = async (r: Req, chosen?: StaffMember | null) => {

    let owner = profile?.id || session?.user?.id || null;
    if (!owner) {
      const { data } = await supabase.auth.getSession();
      owner = data.session?.user?.id || null;
    }

    if (!owner || busyId) return;
    try {
      const { ensureSupabaseSession } = await import('./cloud');
      await ensureSupabaseSession();
      const { ensureDbOwner } = await import('./db');
      await ensureDbOwner(owner);
    } catch {}

    setBusyId(r.id);

    try {

      const conflict = await findScheduleConflict(new Date(r.slot_starts_at));

      if (conflict) {

        Alert.alert('Horario ocupado', 'Ya tenés un turno agendado en ese horario. Rechazá la solicitud o reprogramá la agenda antes de aceptar.');

        return;

      }

      const nowIso = new Date().toISOString();

      let staffPayload: { staff_id: string; staff_name: string; commission_amount: number } | null = null;

      if (chosen) {

        const { data: stRow, error: stErr } = await supabase.from('studio_staff').select('id,name,commission_percent').eq('owner', owner).eq('id', chosen.id).eq('is_active', true).maybeSingle();

        if (stErr || !stRow) {

          Alert.alert('Profesional no disponible', 'Elegí un profesional activo de tu equipo.');

          return;

        }

        const pct = Math.max(0, Math.min(100, Number((stRow as any).commission_percent || 0)));

        staffPayload = { staff_id: (stRow as any).id, staff_name: String((stRow as any).name || ''), commission_amount: Math.round(Number(r.deposit_amount || 0) * pct / 100 * 100) / 100 };

      }

      const { data: updated, error } = await supabase

        .from('appointment_requests')

        .update({ status: 'accepted', approval_status: 'approved', updated_at: nowIso, ...(staffPayload || {}) })

        .eq('id', r.id)

        .eq('owner', owner)

        .in('status', ['pending', 'pending_approval'])

        .select('id,status,approval_status')

        .maybeSingle();

      if (error) {

        Alert.alert('No se pudo aceptar', error.message || 'Probá de nuevo.');

        return;

      }

      if (!updated) {

        Alert.alert('No se pudo aceptar', 'La solicitud ya no está pendiente (quizás ya fue procesada).');

        await refresh();

        return;

      }

      let manageToken: string | null = null;

      try {

        const rTok = await supabase.rpc('create_manage_token', { p_req: r.id, p_owner: owner });

        manageToken = typeof (rTok as any)?.data === 'string' ? (rTok as any).data : null;

      } catch { manageToken = null; }

      const acceptedReq: Req = { ...r, ...(staffPayload || {}), status: 'accepted', approval_status: 'approved', manage_token: typeof manageToken === 'string' ? manageToken : r.manage_token };

      try {
        await registerLocal(acceptedReq, chosen);
      } catch (localErr) {
        console.warn('[accept] registro local omitido', localErr);
      }

      try {
        if (await enableReminders()) await scheduleJobReminders(await listJobs());
        bump();
        await refresh();
      } catch (localErr) {
        console.warn('[accept] recordatorios locales omitidos', localErr);
      }

      setListOpen(false);

      const msg = confirmationMessage(acceptedReq, business, staffPayload?.staff_name || chosen?.name || r.staff_name || null);
      if (r.contact_type === 'whatsapp' && digits(r.contact_value)) {
        openWhatsApp(r.contact_value, msg);
      } else if (r.customer_email) {
        Linking.openURL(`mailto:${String(r.customer_email)}?subject=${encodeURIComponent('Tu turno está confirmado')}&body=${encodeURIComponent(msg)}`).catch(() => undefined);
      }
      if (r.customer_email) {
        void fetch(`${PANEL_URL}/api/booking/notify-confirmed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointment_id: r.id, owner_id: owner }),
        }).catch(() => undefined);
      }

    } catch (e: any) {

      Alert.alert('No se pudo aceptar', e?.message || 'Probá de nuevo.');

    } finally {

      setBusyId(null);

    }

  };

  const reject = (r: Req) => {

    const owner = profile?.id;

    if (!owner || busyId) return;

    Alert.alert('No aceptar el turno', 'El horario vuelve a quedar disponible.', [

      { text: 'Cancelar', style: 'cancel' },

      { text: 'No aceptar', style: 'destructive', onPress: async () => {

        if (busyId) return;

        setBusyId(r.id);

        try {

          const nowIso = new Date().toISOString();

          const { error } = await supabase

            .from('appointment_requests')

            .update({ status: 'rejected', approval_status: 'rejected', updated_at: nowIso })

            .eq('id', r.id)

            .eq('owner', owner)

            .in('status', ['pending', 'pending_approval']);

          if (error) { Alert.alert('No se pudo rechazar', error.message || 'Probá de nuevo.'); return; }

          await refresh();

        } catch (e: any) {

          Alert.alert('No se pudo rechazar', e?.message || 'Probá de nuevo.');

        } finally {

          setBusyId(null);

        }

      } },

    ]);

  };



  const single = !listOpen && shown.length === 1 && !dismissed.includes(shown[0].id) ? shown[0] : null;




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

            {single ? <ReqCard r={single} staff={staff} onAccept={(st) => accept(single, st)} onReject={() => reject(single)} busy={busyId === single.id} /> : null}

          </View>

        </View>

      </Modal>

      <Sheet visible={listOpen} title={`Solicitudes (${shown.length})`} onClose={() => setListOpen(false)}>

        {shown.length ? shown.map((r) => <ReqCard key={r.id} r={r} staff={staff} onAccept={(st) => accept(r, st)} onReject={() => reject(r)} busy={busyId === r.id} />) : <Text style={S.sub}>No hay solicitudes pendientes.</Text>}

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

