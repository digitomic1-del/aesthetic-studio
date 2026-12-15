import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, TextInput, Alert } from 'react-native';
import { Search, Plus, Phone } from 'lucide-react-native';
import { C } from '../theme';
import { money } from '../utils';
import { Client, JobItem, deleteClient, listClients, listJobs, saveClient } from '../db';
import { S, DataCtx, Header, Btn, Field, Sheet } from '../ui';
import { JobRow, JobDetail } from './Jobs';

function ClientForm({ client, visible, onClose }: { client: Client | null; visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const [name, setName] = useState(client ? client.name : '');
  const [phone, setPhone] = useState(client ? client.phone : '');
  const [notes, setNotes] = useState(client ? client.notes : '');
  return (
    <Sheet
      visible={visible}
      title={client ? 'Editar clienta' : 'Nueva clienta'}
      onClose={onClose}
      footer={
        <Btn
          title="Guardar"
          onPress={async () => {
            if (!name.trim()) return;
            await saveClient({ id: client ? client.id : undefined, name: name.trim(), phone: phone.trim(), notes: notes.trim() });
            bump();
            onClose();
          }}
        />
      }
    >
      <Field label="Nombre" value={name} onChangeText={setName} />
      <Field label="Teléfono / WhatsApp" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field label="Notas técnicas (alergias, tipo de uña, preferencias)" value={notes} onChangeText={setNotes} multiline />
    </Sheet>
  );
}

export default function Clients() {
  const { tick, bump } = useContext(DataCtx);
  const [q, setQ] = useState('');
  const [list, setList] = useState<Client[]>([]);
  const [profile, setProfile] = useState<Client | null>(null);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [form, setForm] = useState<{ open: boolean; client: Client | null }>({ open: false, client: null });
  const [detail, setDetail] = useState<JobItem | null>(null);

  useEffect(() => {
    listClients(q).then(setList);
  }, [q, tick]);

  useEffect(() => {
    if (!profile) return;
    listJobs(profile.id).then(setJobs);
    listClients().then((all) => {
      const fresh = all.find((c) => c.id === profile.id);
      if (fresh && (fresh.name !== profile.name || fresh.phone !== profile.phone || fresh.notes !== profile.notes)) setProfile(fresh);
    });
  }, [profile, tick]);

  const valid = jobs.filter((j) => !j.voided && j.status === 'done');
  const spent = valid.reduce((a, j) => a + j.price, 0);

  const remove = (client: Client) => {
    Alert.alert('Eliminar clienta', `Se eliminará "${client.name}". Sus trabajos no se borran, pero quedarán sin clienta asignada.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          await deleteClient(client.id);
          setProfile(null);
          bump();
        },
      },
    ]);
  };

  return (
    <View style={S.screen}>
      <Header title="Clientas" right={<TouchableOpacity onPress={() => setForm({ open: true, client: null })} accessibilityLabel="Nueva clienta" accessibilityRole="button"><Plus size={26} strokeWidth={1.6} color={C.accent} /></TouchableOpacity>} />
      <View style={[S.row, { marginHorizontal: 20, marginBottom: 12, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, gap: 8 }]}>
        <Search size={18} strokeWidth={1.6} color={C.sub} />
        <TextInput value={q} onChangeText={setQ} placeholder="Buscar por nombre" placeholderTextColor={C.sub} style={{ flex: 1, paddingVertical: 12, fontSize: 15, color: C.text }} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <TouchableOpacity style={S.card} activeOpacity={0.75} onPress={() => setProfile(item)}>
            <Text style={S.title}>{item.name}</Text>
            {item.phone ? <Text style={S.sub}>{item.phone}</Text> : null}
          </TouchableOpacity>
        )}
        ListEmptyComponent={<Text style={[S.sub, { textAlign: 'center', marginTop: 40 }]}>No hay clientas para mostrar.</Text>}
      />

      <Sheet visible={!!profile} title={profile ? profile.name : ''} onClose={() => setProfile(null)}>
        {profile ? (
          <>
            <View style={S.card}>
              {profile.phone ? (
                <View style={[S.row, { gap: 8, marginBottom: 8 }]}>
                  <Phone size={16} strokeWidth={1.6} color={C.sub} />
                  <Text style={{ color: C.text }}>{profile.phone}</Text>
                </View>
              ) : null}
              <Text style={S.label}>Notas técnicas</Text>
              <Text style={{ color: C.text, lineHeight: 21 }}>{profile.notes || 'Sin notas.'}</Text>
              <Btn kind="ghost" title="Editar ficha" onPress={() => setForm({ open: true, client: profile })} style={{ marginTop: 14 }} />
              <Btn kind="danger" title="Eliminar clienta" onPress={() => remove(profile)} style={{ marginTop: 10 }} />
            </View>
            <View style={[S.row, { gap: 12, marginBottom: 12 }]}>
              <View style={[S.card, { flex: 1, marginBottom: 0 }]}>
                <Text style={S.small}>Total gastado</Text>
                <Text style={S.amount}>{money(spent)}</Text>
              </View>
              <View style={[S.card, { flex: 1, marginBottom: 0 }]}>
                <Text style={S.small}>Visitas</Text>
                <Text style={S.amount}>{valid.length}</Text>
              </View>
            </View>
            <Text style={[S.h2, { marginVertical: 8 }]}>Trabajos realizados</Text>
            {jobs.length ? jobs.map((j) => <JobRow key={j.id} job={j} onPress={() => setDetail(j)} />) : <Text style={S.sub}>Todavía no tiene trabajos.</Text>}
          </>
        ) : null}
      </Sheet>
      <ClientForm key={form.open ? String(form.client?.id ?? 'new') : 'closed'} client={form.client} visible={form.open} onClose={() => setForm({ open: false, client: null })} />
      <JobDetail job={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
