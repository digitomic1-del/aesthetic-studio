import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Plus, Camera, Image as ImageIcon, CalendarDays } from 'lucide-react-native';
import { C } from '../theme';
import { money, fmtDT, num } from '../utils';
import { Client, ServiceFull, JobItem, listJobs, listClients, listServices, saveClient, createJob, voidJob, getJobServices, photoUri } from '../db';
import { S, DataCtx, Header, Btn, Field, Chip, Sheet, Photo, pickDateTime } from '../ui';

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
      </View>
    </TouchableOpacity>
  );
}

export function JobDetail({ job, onClose }: { job: JobItem | null; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const [svcs, setSvcs] = useState<{ name: string; price: number }[]>([]);
  useEffect(() => {
    if (job) getJobServices(job.id).then(setSvcs);
  }, [job]);
  if (!job) return null;
  const confirmVoid = () =>
    Alert.alert('Anular trabajo', 'Se devuelve al stock lo que se descontó y deja de contar en el balance.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Anular', style: 'destructive', onPress: async () => { await voidJob(job.id); bump(); onClose(); } },
    ]);
  return (
    <Sheet visible title="Trabajo" onClose={onClose} footer={job.voided ? undefined : <Btn kind="danger" title="Anular trabajo" onPress={confirmVoid} />}>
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
        <Text style={[S.small, { marginTop: 6 }]}>Costo de insumos: {money(job.cost)}</Text>
      </View>
      {job.details ? (
        <View style={S.card}>
          <Text style={S.label}>Detalles</Text>
          <Text style={{ color: C.text, lineHeight: 21 }}>{job.details}</Text>
        </View>
      ) : null}
    </Sheet>
  );
}

function JobForm({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<ServiceFull[]>([]);
  const [clientId, setClientId] = useState<number | null>(null);
  const [newMode, setNewMode] = useState(false);
  const [nName, setNName] = useState('');
  const [nPhone, setNPhone] = useState('');
  const [nNotes, setNNotes] = useState('');
  const [sel, setSel] = useState<number[]>([]);
  const [date, setDate] = useState(new Date());
  const [photo, setPhoto] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [price, setPrice] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    listClients().then(setClients);
    listServices().then(setServices);
    setClientId(null); setNewMode(false); setNName(''); setNPhone(''); setNNotes('');
    setSel([]); setDate(new Date()); setPhoto(null); setDetails(''); setPrice(''); setTouched(false); setSaving(false);
  }, [visible]);

  const total = services.filter((s) => sel.includes(s.id)).reduce((a, s) => a + s.price, 0);
  useEffect(() => {
    if (!touched) setPrice(total ? String(total) : '');
  }, [total, touched]);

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
      await createJob({ clientId: cid as number, serviceIds: sel, date, photo, details: details.trim(), price: num(price) });
      bump();
      onClose();
    } catch {
      setSaving(false);
      Alert.alert('No se pudo guardar', 'Probá de nuevo.');
    }
  };

  return (
    <Sheet visible={visible} title="Nuevo trabajo" onClose={onClose} footer={<Btn title="Guardar trabajo" onPress={save} />}>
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

      <Text style={[S.label, { marginTop: 12 }]}>Servicios realizados</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {services.map((s) => (
          <Chip key={s.id} label={`${s.name} · ${money(s.price)}`} active={sel.includes(s.id)} onPress={() => toggle(s.id)} />
        ))}
      </View>
      {!services.length ? <Text style={S.sub}>Primero creá servicios en la pestaña Balance.</Text> : null}

      <Text style={[S.label, { marginTop: 12 }]}>Fecha y horario</Text>
      <Btn kind="ghost" title={fmtDT(date.toISOString())} icon={<CalendarDays size={18} color={C.text} />} onPress={() => pickDateTime(date, setDate)} style={{ marginBottom: 14 }} />

      <Text style={S.label}>Foto del trabajo</Text>
      <View style={[S.row, { gap: 12, marginBottom: 14 }]}>
        {photo ? <Image source={{ uri: photo }} style={{ width: 72, height: 72, borderRadius: 12 }} /> : <Photo name={null} size={72} />}
        <Btn kind="ghost" title="Cámara" icon={<Camera size={18} color={C.text} />} onPress={takePhoto} />
        <Btn kind="ghost" title="Galería" icon={<ImageIcon size={18} color={C.text} />} onPress={pickPhoto} />
      </View>

      <Field label="Qué se hizo (colores, diseño, largo, observaciones)" value={details} onChangeText={setDetails} multiline />
      <Field label="Precio cobrado ($)" value={price} onChangeText={(v) => { setTouched(true); setPrice(v); }} keyboardType="decimal-pad" />
    </Sheet>
  );
}

export default function Jobs() {
  const { tick } = useContext(DataCtx);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<JobItem | null>(null);

  useEffect(() => {
    listJobs().then(setJobs);
  }, [tick]);

  return (
    <View style={S.screen}>
      <Header title="Agenda y trabajos" />
      <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        <Btn title="Nuevo trabajo" icon={<Plus size={18} color="#fff" />} onPress={() => setOpen(true)} />
      </View>
      <FlatList
        data={jobs}
        keyExtractor={(j) => String(j.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        renderItem={({ item }) => <JobRow job={item} onPress={() => setDetail(item)} />}
        ListEmptyComponent={<Text style={[S.sub, { textAlign: 'center', marginTop: 40 }]}>Todavía no hay trabajos. Tocá "Nuevo trabajo" para cargar el primero.</Text>}
      />
      <JobForm visible={open} onClose={() => setOpen(false)} />
      <JobDetail job={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
