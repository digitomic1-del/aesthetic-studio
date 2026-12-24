import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, TextInput, Alert, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Search, Plus, Phone, Camera, Image as ImageIcon } from 'lucide-react-native';
import { C } from '../theme';
import { money, fmtDT } from '../utils';
import { Client, JobItem, ClientPackage, deleteClient, listClients, listJobs, saveClient, createJob, getClientTechProfile, saveClientTechProfile, listClientTechSessions, saveClientTechSession, markClientTechSessionSynced, listClientPackages, saveClientPackage, decrementClientPackage, markClientPackageSynced, photoUri } from '../db';
import { S, DataCtx, Header, Btn, Field, Sheet, Chip } from '../ui';
import { AuthCtx } from '../auth';
import { supabase } from '../cloud';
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

const PHOTO_MAX_WIDTH = 800;
const PHOTO_JPEG_QUALITY = 0.7;

async function compressTechPhoto(uri: string): Promise<Blob> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(uri, { maxWidth: PHOTO_MAX_WIDTH });
  let image = await context.renderAsync();
  if (image.width > PHOTO_MAX_WIDTH) {
    image = await context.resize({ width: PHOTO_MAX_WIDTH }).renderAsync();
  }
  const result = await image.saveAsync({ compress: PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG });
  const res = await fetch(result.uri);
  return await res.blob();
}

async function uploadTechPhoto(owner: string, clientId: number, photo: string | null, tag: 'before' | 'after'): Promise<string | null> {
  if (!photo) return null;
  if (photo.startsWith('http')) return photo;
  const uri = photo.includes('/') ? photo : photoUri(photo);
  let blob: Blob;
  try {
    blob = await compressTechPhoto(uri);
  } catch {
    const res = await fetch(uri);
    blob = await res.blob();
  }
  const path = `${owner}/client_${clientId}_${Date.now()}_${tag}.jpg`;
  const { error } = await supabase.storage.from('client-session-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

async function resolveTechPhoto(path: string | null): Promise<string | null> {
  if (!path || path.startsWith('http')) return path;
  const { data } = await supabase.storage.from('client-session-photos').createSignedUrl(path, 60 * 60 * 24 * 30);
  return data?.signedUrl || null;
}

async function syncTechProfile(owner: string, clientId: number, clientName: string, allergies: string, notes: string) {
  await saveClientTechProfile({ clientId, allergies_warnings: allergies, technical_notes: notes });
  const { data: existing } = await supabase.from('client_technical_records')
    .select('id').eq('owner', owner).eq('client_id', String(clientId)).eq('service_name', 'Ficha técnica').maybeSingle();
  if (existing?.id) {
    await supabase.from('client_technical_records')
      .update({ client_name: clientName, allergies_warnings: allergies, technical_notes: notes, session_date: new Date().toISOString() })
      .eq('owner', owner).eq('id', existing.id);
  } else {
    await supabase.from('client_technical_records').insert({
      owner,
      client_id: String(clientId),
      client_name: clientName,
      service_name: 'Ficha técnica',
      allergies_warnings: allergies,
      technical_notes: notes,
    });
  }
}

async function syncTechRecords(owner: string, clientId: number) {
  const local = await listClientTechSessions(clientId);
  for (const s of local.filter((x) => !x.synced)) {
    const before = await uploadTechPhoto(owner, clientId, s.before_photo, 'before');
    const after = await uploadTechPhoto(owner, clientId, s.after_photo, 'after');
    const { data, error } = await supabase.from('client_technical_records').insert({
      owner,
      client_id: String(clientId),
      client_name: s.client_name,
      service_name: s.service_name,
      session_date: s.session_date,
      technical_notes: s.technical_notes,
      allergies_warnings: s.allergies_warnings,
      before_photo_url: before,
      after_photo_url: after,
    }).select('id').maybeSingle();
    if (!error && data?.id) await markClientTechSessionSynced(s.id, data.id);
  }
  const { data: remote } = await supabase.from('client_technical_records')
    .select('*').eq('owner', owner).eq('client_id', String(clientId))
    .order('session_date', { ascending: false }).limit(100);
  if (!remote?.length) return;
  const current = await listClientTechSessions(clientId);
  for (const r of remote as any[]) {
    if (r.service_name === 'Ficha técnica') {
      await saveClientTechProfile({
        clientId,
        allergies_warnings: String(r.allergies_warnings || ''),
        technical_notes: String(r.technical_notes || ''),
      });
      continue;
    }
    if (current.some((x) => x.cloud_id === r.id)) continue;
    const beforeUrl = await resolveTechPhoto(r.before_photo_url || null);
    const afterUrl = await resolveTechPhoto(r.after_photo_url || null);
    await saveClientTechSession({
      id: `cloud_${r.id}`,
      clientId,
      clientName: String(r.client_name || ''),
      serviceName: String(r.service_name || ''),
      sessionDate: new Date(r.session_date),
      technicalNotes: String(r.technical_notes || ''),
      allergiesWarnings: String(r.allergies_warnings || ''),
      beforePhoto: beforeUrl,
      afterPhoto: afterUrl,
      cloudId: r.id,
      synced: 1,
    });
  }
}

async function syncClientPackages(owner: string, clientId: number) {
  const local = await listClientPackages(clientId);
  for (const p of local.filter((x) => !x.synced)) {
    const { error } = await supabase.from('client_packages').upsert({
      id: p.id, owner, client_id: String(clientId), client_name: p.client_name,
      package_name: p.package_name, service_name: p.service_name || null,
      total_sessions: Number(p.total_sessions), used_sessions: Number(p.used_sessions),
      price_paid: Number(p.price_paid || 0), status: p.status || 'active',
    }, { onConflict: 'id' });
    if (!error) await markClientPackageSynced(p.id, p.id);
  }
  const { data: remote } = await supabase.from('client_packages')
    .select('*').eq('owner', owner).eq('client_id', String(clientId))
    .order('created_at', { ascending: false }).limit(100);
  if (!remote?.length) return;
  for (const r of remote as any[]) {
    await saveClientPackage({
      id: r.id, clientId, clientName: String(r.client_name || ''),
      packageName: String(r.package_name || 'Paquete'), serviceName: String(r.service_name || ''),
      totalSessions: Number(r.total_sessions || 1), usedSessions: Number(r.used_sessions || 0),
      pricePaid: Number(r.price_paid || 0), status: String(r.status || 'active'),
      cloudId: r.id, synced: 1,
    });
  }
}

export default function Clients() {
  const { tick, bump } = useContext(DataCtx);
  const auth = useContext(AuthCtx);
  const [q, setQ] = useState('');
  const [list, setList] = useState<Client[]>([]);
  const [profile, setProfile] = useState<Client | null>(null);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [form, setForm] = useState<{ open: boolean; client: Client | null }>({ open: false, client: null });
  const [detail, setDetail] = useState<JobItem | null>(null);
  const [tab, setTab] = useState<'historial' | 'ficha' | 'paquetes'>('historial');
  const [techAllergies, setTechAllergies] = useState('');
  const [techNotes, setTechNotes] = useState('');
  const [techSaving, setTechSaving] = useState(false);
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessService, setSessService] = useState('');
  const [sessNotes, setSessNotes] = useState('');
  const [beforePhoto, setBeforePhoto] = useState<string | null>(null);
  const [afterPhoto, setAfterPhoto] = useState<string | null>(null);
  const [sessBusy, setSessBusy] = useState(false);
  const [packages, setPackages] = useState<ClientPackage[]>([]);
  const [pkgName, setPkgName] = useState('');
  const [pkgService, setPkgService] = useState('');
  const [pkgSessions, setPkgSessions] = useState('6');
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgLinkBalance, setPkgLinkBalance] = useState(false);
  const [pkgBusy, setPkgBusy] = useState(false);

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
    const reload = async () => {
      const [p, rows, pkgs] = await Promise.all([getClientTechProfile(profile.id), listClientTechSessions(profile.id), listClientPackages(profile.id)]);
      setTechAllergies(p?.allergies_warnings || '');
      setTechNotes(p?.technical_notes || '');
      setSessions(rows);
      setPackages(pkgs);
    };
    void reload();
    if (auth.profile?.id) {
      void Promise.all([syncTechRecords(auth.profile.id, profile.id), syncClientPackages(auth.profile.id, profile.id)]).then(reload).catch(() => {});
    }
  }, [profile?.id, auth.profile?.id, tick]);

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

  const photoSrc = (v: string | null | undefined) => (v ? (v.includes('/') ? v : photoUri(v)) : null);

  const pickPhoto = async (setter: (v: string | null) => void) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, allowsEditing: true, aspect: [3, 4] });
    if (!r.canceled && r.assets?.[0]?.uri) setter(r.assets[0].uri);
  };

  const saveTechProfile = async () => {
    if (!profile || techSaving) return;
    setTechSaving(true);
    try {
      await saveClientTechProfile({ clientId: profile.id, allergies_warnings: techAllergies.trim(), technical_notes: techNotes.trim() });
      if (auth.profile?.id) await syncTechProfile(auth.profile.id, profile.id, profile.name, techAllergies.trim(), techNotes.trim());
      Alert.alert('Ficha guardada', 'Notas técnicas y alertas sincronizadas.');
    } catch (e: any) {
      Alert.alert('No se pudo guardar', e?.message || 'Intentá de nuevo.');
    } finally {
      setTechSaving(false);
    }
  };

  const saveSession = async () => {
    if (!profile || sessBusy) return;
    setSessBusy(true);
    try {
      await saveClientTechSession({
        clientId: profile.id,
        clientName: profile.name,
        serviceName: sessService.trim() || 'Sesión',
        sessionDate: new Date(),
        technicalNotes: sessNotes.trim(),
        allergiesWarnings: techAllergies.trim(),
        beforePhoto,
        afterPhoto,
      });
      if (auth.profile?.id) await syncTechRecords(auth.profile.id, profile.id);
      setSessions(await listClientTechSessions(profile.id));
      setSessService('');
      setSessNotes('');
      setBeforePhoto(null);
      setAfterPhoto(null);
      Alert.alert('Sesión guardada', 'Evolución sincronizada con tu cuenta.');
    } catch (e: any) {
      Alert.alert('No se pudo guardar', e?.message || 'Intentá de nuevo.');
    } finally {
      setSessBusy(false);
    }
  };

  const savePackage = async () => {
    if (!profile || pkgBusy) return;
    const name = pkgName.trim();
    const count = Math.max(1, Math.floor(Number(pkgSessions.replace(',', '.') || 0)));
    const price = Math.max(0, Number(pkgPrice.replace(',', '.') || 0));
    if (!name || count < 1) {
      Alert.alert('Datos incompletos', 'Ingresá el nombre del paquete y la cantidad de sesiones.');
      return;
    }
    setPkgBusy(true);
    try {
      await saveClientPackage({
        clientId: profile.id, clientName: profile.name, packageName: name,
        serviceName: pkgService.trim(), totalSessions: count, pricePaid: price,
      });
      if (pkgLinkBalance && price > 0) {
        await createJob({
          clientId: profile.id, serviceIds: [], date: new Date(), photo: null,
          details: `Paquete prepago: ${name}`, price, paymentMethod: 'efectivo',
        });
      }
      if (auth.profile?.id) await syncClientPackages(auth.profile.id, profile.id);
      setPackages(await listClientPackages(profile.id));
      setPkgName(''); setPkgService(''); setPkgSessions('6'); setPkgPrice(''); setPkgLinkBalance(false);
      bump();
      Alert.alert('Paquete guardado', `${count} sesiones disponibles para ${profile.name}.`);
    } catch (e: any) {
      Alert.alert('No se pudo guardar', e?.message || 'Intentá de nuevo.');
    } finally {
      setPkgBusy(false);
    }
  };

  const consumeSession = (pkg: ClientPackage) => {
    const clientId = profile?.id;
    if (!clientId || pkg.used_sessions >= pkg.total_sessions) return;
    void (async () => {
      await decrementClientPackage(pkg.id);
      if (auth.profile?.id) await syncClientPackages(auth.profile.id, clientId).catch(() => {});
      setPackages(await listClientPackages(clientId));
      bump();
    })();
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
            <View style={[S.row, { marginBottom: 12 }]}>
              <Chip label="Historial" active={tab === 'historial'} onPress={() => setTab('historial')} />
              <Chip label="Paquetes y sesiones" active={tab === 'paquetes'} onPress={() => setTab('paquetes')} />
              <Chip label="Ficha técnica y evolución" active={tab === 'ficha'} onPress={() => setTab('ficha')} />
            </View>
            {tab === 'historial' ? (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Trabajos realizados</Text>
                {jobs.length ? jobs.map((j) => <JobRow key={j.id} job={j} onPress={() => setDetail(j)} />) : <Text style={S.sub}>Todavía no tiene trabajos.</Text>}
              </>
            ) : tab === 'paquetes' ? (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Paquetes &amp; sesiones prepago</Text>
                <View style={S.card}>
                  <Field label="Nombre del paquete" value={pkgName} onChangeText={setPkgName} placeholder="Ej: Pack 6 sesiones" />
                  <Field label="Servicio (opcional)" value={pkgService} onChangeText={setPkgService} placeholder="Ej: gelish, extensiones..." />
                  <Field label="Cantidad de sesiones" value={pkgSessions} onChangeText={setPkgSessions} keyboardType="number-pad" />
                  <Field label="Importe cobrado (opcional)" value={pkgPrice} onChangeText={setPkgPrice} keyboardType="decimal-pad" />
                  <TouchableOpacity onPress={() => setPkgLinkBalance((v) => !v)} style={[S.row, { gap: 8, alignItems: 'center', marginVertical: 10 }]} accessibilityRole="checkbox" accessibilityState={{ checked: pkgLinkBalance }}>
                    <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1, borderColor: C.accent, backgroundColor: pkgLinkBalance ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {pkgLinkBalance ? <Text style={{ color: C.bg, fontSize: 13, fontWeight: '700' }}>✓</Text> : null}
                    </View>
                    <Text style={{ color: C.text, flex: 1, fontSize: 13 }}>Registrar el cobro en Balance</Text>
                  </TouchableOpacity>
                  <Btn title={pkgBusy ? 'Guardando...' : 'Vender paquete'} disabled={pkgBusy} onPress={savePackage} />
                </View>
                {packages.length ? packages.map((pkg) => {
                  const used = Number(pkg.used_sessions || 0);
                  const total = Math.max(1, Number(pkg.total_sessions || 1));
                  const remaining = Math.max(0, total - used);
                  const pct = Math.min(1, used / total);
                  return (
                    <View key={pkg.id} style={S.card}>
                      <View style={[S.row, { justifyContent: 'space-between' }]}>
                        <Text style={S.title}>{pkg.package_name}</Text>
                        <Text style={S.amount}>{used} / {total}</Text>
                      </View>
                      {pkg.service_name ? <Text style={S.small}>{pkg.service_name}</Text> : null}
                      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden', marginVertical: 10 }}>
                        <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: remaining === 0 ? C.accent : C.text }} />
                      </View>
                      <Text style={S.small}>
                        {remaining === 0
                          ? `Paquete completado · ${money(Number(pkg.price_paid || 0))} cobrados`
                          : `Quedan ${remaining} sesiones · ${money(Number(pkg.price_paid || 0))} cobrados`}
                      </Text>
                      {remaining > 0 ? (
                        <Btn kind="ghost" title="Descontar 1 sesión" onPress={() => consumeSession(pkg)} style={{ marginTop: 10 }} />
                      ) : null}
                      {!pkg.synced ? <Text style={[S.small, { marginTop: 6, color: C.sub }]}>Pendiente de sincronizar</Text> : null}
                    </View>
                  );
                }) : <Text style={S.sub}>Todavía no vendiste paquetes a esta clienta.</Text>}
              </>
            ) : (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Ficha técnica permanente</Text>
                <Field label="Alergias / advertencias" value={techAllergies} onChangeText={setTechAllergies} multiline />
                <Field label="Notas técnicas permanentes" value={techNotes} onChangeText={setTechNotes} multiline />
                <Btn kind="ghost" title={techSaving ? 'Guardando...' : 'Guardar ficha técnica'} disabled={techSaving} onPress={saveTechProfile} style={{ marginBottom: 16 }} />
                <Text style={[S.h2, { marginVertical: 8 }]}>Evolución (antes / después)</Text>
                <View style={S.card}>
                  <Field label="Servicio" value={sessService} onChangeText={setSessService} placeholder="Ej: extensiones, gelish..." />
                  <Field label="Notas de la sesión" value={sessNotes} onChangeText={setSessNotes} multiline />
                  <View style={[S.row, { gap: 10, marginVertical: 10 }]}>
                    <TouchableOpacity style={[S.row, { flex: 1, gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border }]} onPress={() => pickPhoto(setBeforePhoto)}>
                      <Camera size={18} color={C.accent} />
                      <Text style={{ color: C.text, fontSize: 13 }}>Antes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[S.row, { flex: 1, gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border }]} onPress={() => pickPhoto(setAfterPhoto)}>
                      <ImageIcon size={18} color={C.accent} />
                      <Text style={{ color: C.text, fontSize: 13 }}>Después</Text>
                    </TouchableOpacity>
                  </View>
                  {beforePhoto || afterPhoto ? (
                    <View style={[S.row, { gap: 10, marginBottom: 10 }]}>
                      {beforePhoto ? <Image source={{ uri: beforePhoto }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                      {afterPhoto ? <Image source={{ uri: afterPhoto }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                    </View>
                  ) : null}
                  <Btn title={sessBusy ? 'Guardando...' : 'Guardar sesión'} disabled={sessBusy} onPress={saveSession} />
                </View>
                {sessions.length ? sessions.map((s) => (
                  <View key={s.id} style={S.card}>
                    <View style={[S.row, { justifyContent: 'space-between' }]}>
                      <Text style={S.title}>{s.service_name || 'Sesión'}</Text>
                      <Text style={S.small}>{fmtDT(s.session_date)}</Text>
                    </View>
                    {s.technical_notes ? <Text style={{ color: C.text, marginTop: 6 }}>{s.technical_notes}</Text> : null}
                    <View style={[S.row, { gap: 10, marginTop: 10 }]}>
                      {s.before_photo ? <Image source={{ uri: photoSrc(s.before_photo)! }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                      {s.after_photo ? <Image source={{ uri: photoSrc(s.after_photo)! }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                    </View>
                    {!s.synced ? <Text style={[S.small, { marginTop: 6, color: C.sub }]}>Pendiente de sincronizar</Text> : null}
                  </View>
                )) : <Text style={S.sub}>Todavía no registraste sesiones de evolución.</Text>}
              </>
            )}
          </>
        ) : null}
      </Sheet>
      <ClientForm key={form.open ? String(form.client?.id ?? 'new') : 'closed'} client={form.client} visible={form.open} onClose={() => setForm({ open: false, client: null })} />
      <JobDetail job={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
