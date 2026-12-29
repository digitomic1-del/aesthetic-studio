import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { View, Text, SectionList, TouchableOpacity, Alert, Image, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Plus, Camera, Image as ImageIcon, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { C } from '../theme';
import { money, fmtDT, num, MONTHS } from '../utils';
import { Client, ServiceFull, JobItem, StaffMember, listJobs, listClients, listServices, listStaff, saveClient, createJob, updateJob, voidJob, completeJob, restoreJob, getJobServices, getJobServiceIds, photoUri } from '../db';
import { BellButton } from '../requests';
import { S, DataCtx, Header, Btn, Field, Chip, Sheet, Photo, pickDateTime } from '../ui';
import { usePlanFeatures } from '../entitlements';

export function JobRow({ job, onPress }: { job: JobItem; onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={[S.card, S.row, { gap: 12, opacity: job.voided ? 0.5 : 1 }]}>
      <Photo name={job.photo} size={64} />
      <View style={{ flex: 1 }}>
        <Text style={S.title}>{job.client_name ?? 'Clienta eliminada'}</Text>
        <Text style={S.sub} numberOfLines={1}>{job.services}</Text>
        <Text style={S.small}>{fmtDT(job.date)}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={S.amount}>{money(job.price)}</Text>
        {job.voided ? <Text style={{ color: C.danger, fontSize: 11, marginTop: 2 }}>Anulado</Text> : null}
        {!job.voided && job.status === 'scheduled' ? <Text style={{ color: C.accentDark, fontSize: 11, marginTop: 2 }}>Pendiente</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

export function JobDetail({ job, onClose, onEdit }: { job: JobItem | null; onClose: () => void; onEdit?: (job: JobItem) => void }) {
  const { bump } = useContext(DataCtx);
  const { isReception } = usePlanFeatures();
  const [svcs, setSvcs] = useState<{ name: string; price: number }[]>([]);
  const [clientPhone, setClientPhone] = useState<string>('');

  useEffect(() => {
    if (job) {
      getJobServices(job.id).then(setSvcs);
      if (job.client_id) {
        listClients().then((clients) => {
          const found = clients.find((c) => c.id === job.client_id);
          if (found?.phone) setClientPhone(found.phone);
        });
      }
    }
  }, [job]);

  if (!job) return null;

  const openWhatsApp = (msg: string) => {
    if (!clientPhone) return Alert.alert('Sin teléfono', 'Esta clienta no tiene número de WhatsApp registrado.');
    const phone = clientPhone.replace(/\D/g, '');
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
    Linking.openURL(url).catch(() => Alert.alert('Error', 'No se pudo abrir WhatsApp.'));
  };

  const confirmVoid = () =>
    Alert.alert('Anular', 'Podés deshacerlo durante 1 hora; después desaparece de la lista. Se devuelve al stock lo descontado y deja de contar en el balance.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Anular', style: 'destructive', onPress: async () => { await voidJob(job.id); bump(); onClose(); } },
    ]);
  return (
    <Sheet visible title="Trabajo" onClose={onClose} footer={
        job.voided ? undefined : (
          <View style={{ gap: 10 }}>
            {job.status === 'scheduled' ? (
              <Btn title="Marcar como realizado" onPress={async () => { await completeJob(job.id); bump(); onClose(); }} />
            ) : null}
            {onEdit ? <Btn kind="ghost" title="Editar trabajo o turno" onPress={() => onEdit(job)} /> : null}
            <Btn kind="danger" title={job.status === 'scheduled' ? 'Anular turno' : 'Anular trabajo'} onPress={confirmVoid} />
          </View>
        )
      }>
      {job.photo ? (
        <Image source={{ uri: photoUri(job.photo) }} style={{ width: '100%', aspectRatio: 1, borderRadius: 16, marginBottom: 16, backgroundColor: C.border }} />
      ) : null}
      <Text style={S.h2}>{job.client_name ?? 'Clienta eliminada'}</Text>
      <Text style={[S.sub, { marginBottom: 14 }]}>{fmtDT(job.date)}</Text>
      {job.voided ? <Text style={{ color: C.danger, marginBottom: 12 }}>Este trabajo está anulado.</Text> : null}
      <View style={S.card}>
        {svcs.map((s, i) => (
          <View key={i} style={[S.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
            <Text style={{ color: C.text }}>{s.name}</Text>
            <Text style={S.sub}>{money(s.price)}</Text>
          </View>
        ))}
        <View style={[S.row, { justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border }]}>
          <Text style={S.title}>Cobrado</Text>
          <Text style={S.amount}>{money(job.price)}</Text>
        </View>
        {!isReception ? <Text style={[S.small, { marginTop: 6 }]}>Costo de insumos: {money(job.cost)}</Text> : null}
      </View>
      {job.details ? (
        <View style={S.card}>
          <Text style={S.label}>Detalles</Text>
          <Text style={{ color: C.text, lineHeight: 21 }}>{job.details}</Text>
        </View>
      ) : null}
      {clientPhone ? (
        <View style={[S.card, { gap: 8 }]}>
          <Text style={S.label}>WhatsApp / Recordatorios ($0)</Text>
          <Btn kind="ghost" title="📲 Confirmar turno por WhatsApp" onPress={() => openWhatsApp(`¡Hola ${job.client_name || 'clienta'}! Te escribimos de Aesthetic Studio para confirmarte tu turno el ${fmtDT(job.date)}. ¡Te esperamos!`)} />
          <Btn kind="ghost" title="⏰ Recordatorio 24h por WhatsApp" onPress={() => openWhatsApp(`¡Hola ${job.client_name || 'clienta'}! Te recordamos tu turno en Aesthetic Studio para mañana a las ${fmtDT(job.date)}. ¡Por favor avísanos si necesitas reprogramar!`)} />
          <Btn kind="ghost" title="🔄 Aviso de reprogramación" onPress={() => openWhatsApp(`¡Hola ${job.client_name || 'clienta'}! Queremos coordinar la reprogramación de tu turno agendado en Aesthetic Studio. ¿Qué horario te queda cómodo?`)} />
        </View>
      ) : null}
    </Sheet>
  );
}

function JobForm({ visible, onClose, job = null }: { visible: boolean; onClose: () => void; job?: JobItem | null }) {
  const { bump } = useContext(DataCtx);
  const { isReception } = usePlanFeatures();
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<ServiceFull[]>([]);
  const [clientId, setClientId] = useState<number | null>(job ? job.client_id : null);
  const [newMode, setNewMode] = useState(false);
  const [nName, setNName] = useState('');
  const [nPhone, setNPhone] = useState('');
  const [nNotes, setNNotes] = useState('');
  const [sel, setSel] = useState<number[]>([]);
  const [date, setDate] = useState(job ? new Date(job.date) : new Date());
  const [photo, setPhoto] = useState<string | null>(job ? job.photo : null);
  const [details, setDetails] = useState(job ? job.details : '');
  const [price, setPrice] = useState(job ? String(job.price) : '');
  const [touched, setTouched] = useState(!!job);
  const [saving, setSaving] = useState(false);
  const [scheduled, setScheduled] = useState(job ? job.status === 'scheduled' : false);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffId, setStaffId] = useState<string | null>((job as any)?.staff_id || null);

  useEffect(() => {
    if (!visible) return;
    listClients().then(setClients);
    listServices().then(setServices);
    listStaff(true).then(setStaff);
    if (job) getJobServiceIds(job.id).then(setSel);
  }, [visible, job]);

  const total = services.filter((s) => sel.includes(s.id)).reduce((a, s) => a + s.price, 0);
  const effectivePrice = touched ? price : total ? String(total) : '';
  const photoSrc = photo ? (photo.includes('/') ? photo : photoUri(photo)) : null;

  const toggle = (id: number) => setSel((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Sin permiso', 'Habilitá el acceso a la cámara en los ajustes del celular.');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!r.canceled) setPhoto(r.assets[0].uri);
  };
  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (!r.canceled) setPhoto(r.assets[0].uri);
  };

  const save = async () => {
    if (saving) return;
    let cid = clientId;
    if (newMode && !nName.trim()) return Alert.alert('Falta el nombre', 'Escribí el nombre de la clienta nueva.');
    if (!newMode && !cid) return Alert.alert('Falta la clienta', 'Elegí una clienta o creá una nueva.');
    if (!sel.length) return Alert.alert('Falta el servicio', 'Elegí al menos un servicio.');
    setSaving(true);
    try {
      if (newMode) cid = await saveClient({ name: nName.trim(), phone: nPhone.trim(), notes: nNotes.trim() });
      const st = staff.find((x) => x.id === staffId) || null;
      if (job) {
        await updateJob({ id: job.id, clientId: cid as number, serviceIds: sel, date, photo, details: details.trim(), price: num(effectivePrice), scheduled, staffId: st?.id || null, staffName: st?.name || '', commissionPercent: st?.commission_percent || 0 });
      } else {
        await createJob({ clientId: cid as number, serviceIds: sel, date, photo, details: details.trim(), price: num(effectivePrice), scheduled, staffId: st?.id || null, staffName: st?.name || '', commissionPercent: st?.commission_percent || 0 });
      }
      bump();
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : 'Probá de nuevo.');
    }
  };

  return (
    <Sheet visible={visible} title={job ? 'Editar trabajo o turno' : 'Nuevo trabajo o turno'} onClose={onClose} footer={<Btn title={job ? 'Guardar cambios' : scheduled ? 'Agendar turno' : 'Guardar trabajo'} onPress={save} />}>
      <View style={{ flexDirection: 'row', marginBottom: 8 }}>
        <Chip label="Ya realizado" active={!scheduled} onPress={() => setScheduled(false)} />
        <Chip label="Agendar turno" active={scheduled} onPress={() => setScheduled(true)} />
      </View>
      <Text style={S.label}>Clienta</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {clients.map((c) => (
          <Chip key={c.id} label={c.name} active={!newMode && clientId === c.id} onPress={() => { setNewMode(false); setClientId(c.id); }} />
        ))}
        <Chip label="+ Nueva clienta" active={newMode} onPress={() => { setNewMode(true); setClientId(null); }} />
      </View>
      {newMode ? (
        <View style={[S.card, { marginTop: 4 }]}>
          <Field label="Nombre" value={nName} onChangeText={setNName} />
          <Field label="Teléfono / WhatsApp" value={nPhone} onChangeText={setNPhone} keyboardType="phone-pad" />
          <Field label="Notas sobre sus uñas" value={nNotes} onChangeText={setNNotes} multiline />
        </View>
      ) : null}

      <Text style={[S.label, { marginTop: 12 }]}>Servicios</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {services.map((s) => (
          <Chip key={s.id} label={`${s.name} · ${money(s.price)}`} active={sel.includes(s.id)} onPress={() => toggle(s.id)} />
        ))}
      </View>
      {!services.length ? <Text style={S.sub}>{isReception ? 'Primero creá servicios en Turnos → Servicios.' : 'Primero creá servicios en la pestaña Balance.'}</Text> : null}

      <Text style={[S.label, { marginTop: 12 }]}>Fecha y horario</Text>
      <Btn kind="ghost" title={fmtDT(date.toISOString())} icon={<CalendarDays size={18} color={C.text} />} onPress={() => pickDateTime(date, setDate)} style={{ marginBottom: 14 }} />

      {staff.length ? (
        <>
          <Text style={S.label}>Profesional (opcional)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip label="Sin asignar" active={!staffId} onPress={() => setStaffId(null)} />
            {staff.map((st) => <Chip key={st.id} label={`${st.name}${st.role_label ? ` (${st.role_label})` : ''}`} active={staffId === st.id} onPress={() => setStaffId(st.id)} />)}
          </View>
          {!isReception ? <Text style={[S.small, { marginBottom: 10 }]}>La comisión se calcula al cobrar/realizar el turno.</Text> : null}
        </>
      ) : null}

      <Text style={S.label}>Foto del trabajo</Text>
      <View style={[S.row, { gap: 12, marginBottom: 14 }]}>
        {photoSrc ? <Image source={{ uri: photoSrc }} style={{ width: 72, height: 72, borderRadius: 12 }} /> : <Photo name={null} size={72} />}
        <Btn kind="ghost" title="Cámara" icon={<Camera size={18} color={C.text} />} onPress={takePhoto} />
        <Btn kind="ghost" title="Galería" icon={<ImageIcon size={18} color={C.text} />} onPress={pickPhoto} />
      </View>

      <Field label="Qué se hizo (colores, diseño, largo, observaciones)" value={details} onChangeText={setDetails} multiline />
      <Field label="Precio cobrado ($)" value={effectivePrice} onChangeText={(v) => { setTouched(true); setPrice(v); }} keyboardType="decimal-pad" />
    </Sheet>
  );
}

const minsLeft = (voidedAt: string, now: number) =>
  Math.max(1, Math.ceil((new Date(voidedAt).getTime() + 3600000 - now) / 60000));

export default function Jobs() {
  const { tick, bump } = useContext(DataCtx);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<JobItem | null>(null);
  const [editing, setEditing] = useState<JobItem | null>(null);
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [cursor, setCursor] = useState(new Date());
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    listJobs().then((data) => { setJobs(data); setNow(Date.now()); });
  }, []);
  useEffect(() => { load(); }, [tick, load]);
  // cada 30 s se refresca: los anulados que pasan de 1 hora desaparecen solos
  useEffect(() => {
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const shift = (d: number) =>
    setCursor((c) => (mode === 'month' ? new Date(c.getFullYear(), c.getMonth() + d, 1) : new Date(c.getFullYear() + d, c.getMonth(), 1)));

  const sections = useMemo(() => {
    const inPeriod = (j: JobItem) => {
      const d = new Date(j.date);
      return d.getFullYear() === cursor.getFullYear() && (mode === 'year' || d.getMonth() === cursor.getMonth());
    };
    const inP = jobs.filter(inPeriod);
    const pending = inP.filter((j) => !j.voided && j.status === 'scheduled').sort((a, b) => (a.date < b.date ? -1 : 1));
    const done = inP.filter((j) => !j.voided && j.status === 'done');
    const voided = inP.filter((j) => j.voided && j.voided_at);
    return [
      { title: 'Próximos y pendientes', data: pending },
      { title: 'Realizados', data: done },
      { title: 'Anulados (se pueden deshacer durante 1 hora)', data: voided },
    ].filter((sec) => sec.data.length > 0);
  }, [jobs, mode, cursor]);

  const label = mode === 'month' ? `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}` : String(cursor.getFullYear());

  return (
    <View style={S.screen}>
      <Header title="Agenda y trabajos" right={<BellButton />} />
      <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        <Btn title="Nuevo trabajo o turno" icon={<Plus size={18} color="#fff" />} onPress={() => { setEditing(null); setOpen(true); }} />
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
        <Chip label="Mes" active={mode === 'month'} onPress={() => setMode('month')} />
        <Chip label="Año" active={mode === 'year'} onPress={() => setMode('year')} />
      </View>
      <View style={[S.row, { justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 8 }]}>
        <TouchableOpacity onPress={() => shift(-1)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><ChevronLeft size={26} strokeWidth={1.6} color={C.text} /></TouchableOpacity>
        <Text style={S.h2}>{label}</Text>
        <TouchableOpacity onPress={() => shift(1)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><ChevronRight size={26} strokeWidth={1.6} color={C.text} /></TouchableOpacity>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(j) => String(j.id)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        renderSectionHeader={({ section }) => (
          <Text style={[S.title, { marginTop: 12, marginBottom: 8, color: C.sub }]}>{section.title} · {section.data.length}</Text>
        )}
        renderItem={({ item }) => (
          <View>
            <JobRow job={item} onPress={() => setDetail(item)} />
            {item.voided && item.voided_at ? (
              <Btn
                kind="ghost"
                title={`Deshacer anulación · quedan ${minsLeft(item.voided_at, now)} min`}
                onPress={async () => {
                  const ok = await restoreJob(item.id);
                  if (!ok) Alert.alert('Ya no se puede deshacer');
                  bump();
                }}
                style={{ marginTop: -4, marginBottom: 12 }}
              />
            ) : null}
          </View>
        )}
        ListEmptyComponent={<Text style={[S.sub, { textAlign: 'center', marginTop: 40 }]}>No hay trabajos ni turnos en este período.</Text>}
      />
      <JobForm key={open ? (editing ? `edit-${editing.id}` : 'new') : 'closed'} visible={open} job={editing} onClose={() => { setOpen(false); setEditing(null); }} />
      <JobDetail job={detail} onClose={() => setDetail(null)} onEdit={(j) => { setDetail(null); setEditing(j); setOpen(true); }} />
    </View>
  );
}
