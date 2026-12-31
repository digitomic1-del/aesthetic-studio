import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, TextInput, Alert, Image, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Search, Plus, Phone, Camera, Image as ImageIcon, Sparkles } from 'lucide-react-native';
import { C } from '../theme';
import { money, fmtDT, num } from '../utils';
import { Client, JobItem, ClientPackage, deleteClient, listClients, listJobs, saveClient, createJob, getClientTechProfile, saveClientTechProfile, listClientTechSessions, saveClientTechSession, markClientTechSessionSynced, listClientPackages, saveClientPackage, decrementClientPackage, markClientPackageSynced, photoUri } from '../db';
import { S, DataCtx, Header, Btn, Field, Sheet, Chip } from '../ui';
import { AuthCtx } from '../auth';
import { supabase } from '../cloud';
import { createRealtimeChannel } from '../realtime';
import { PANEL_URL } from '../config';
import { usePlanFeatures, ModuleGateCard } from '../entitlements';
import { JobRow, JobDetail } from './Jobs';

type ClientTab = 'historial' | 'paquetes' | 'ficha' | 'consentimientos' | 'giftcards';

type ConsentRow = {
  id: string;
  client_id: number | null;
  client_name: string | null;
  service_name: string | null;
  consent_text: string | null;
  signed_at: string | null;
};

type GiftCardRow = {
  id: string;
  code: string;
  amount: number | string;
  currency: string;
  sender_name: string;
  recipient_name: string;
  is_redeemed: boolean;
  redeemed_at: string | null;
  expires_at: string | null;
  created_at: string;
};

const DEFAULT_CONSENT_TEXT = 'Consentimiento informado para tratamiento estÃ©tico. La clienta declara haber informado alergias, medicaciÃ³n y condiciones de salud relevantes, comprende el procedimiento indicado, sus cuidados posteriores y posibles efectos esperables, y acepta su realizaciÃ³n de forma libre y voluntaria.';

const newGiftCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return `GC-${s.slice(0, 4)}-${s.slice(4)}`;
};

function isExpiredIso(iso: string | null): boolean {
  return !!iso && new Date(iso).getTime() < Date.now();
}

function confirmCross(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Confirmar', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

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
      <Field label="TelÃ©fono / WhatsApp" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field label="Notas tÃ©cnicas (alergias, tipo de uÃ±a, preferencias)" value={notes} onChangeText={setNotes} multiline />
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
    .select('id').eq('owner', owner).eq('client_id', String(clientId)).eq('service_name', 'Ficha tÃ©cnica').maybeSingle();
  if (existing?.id) {
    await supabase.from('client_technical_records')
      .update({ client_name: clientName, allergies_warnings: allergies, technical_notes: notes, session_date: new Date().toISOString() })
      .eq('owner', owner).eq('id', existing.id);
  } else {
    await supabase.from('client_technical_records').insert({
      owner,
      client_id: String(clientId),
      client_name: clientName,
      service_name: 'Ficha tÃ©cnica',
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
    if (r.service_name === 'Ficha tÃ©cnica') {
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
  const pf = usePlanFeatures();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Client[]>([]);
  const [profile, setProfile] = useState<Client | null>(null);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [form, setForm] = useState<{ open: boolean; client: Client | null }>({ open: false, client: null });
  const [detail, setDetail] = useState<JobItem | null>(null);
  const [tab, setTab] = useState<ClientTab>('historial');
  const [consents, setConsents] = useState<ConsentRow[]>([]);
  const [consentService, setConsentService] = useState('');
  const [consentText, setConsentText] = useState(DEFAULT_CONSENT_TEXT);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentMsg, setConsentMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [giftCards, setGiftCards] = useState<GiftCardRow[]>([]);
  const [gcQuery, setGcQuery] = useState('');
  const [gcRecipient, setGcRecipient] = useState('');
  const [gcSender, setGcSender] = useState('');
  const [gcAmount, setGcAmount] = useState('');
  const [gcBusy, setGcBusy] = useState(false);
  const [gcMsg, setGcMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState('');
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
    let alive = true;
    listClients(q)
      .then((rows) => { if (alive) setList(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[clients] listClients fallÃ³:', err instanceof Error ? err.message : String(err)); if (alive) setList([]); });
    return () => { alive = false; };
  }, [q, tick]);

  useEffect(() => {
    const pid = profile?.id;
    let alive = true;
    if (!pid) {
      void Promise.resolve().then(() => { if (alive) { setJobs([]); setSessions([]); setPackages([]); } });
      return () => { alive = false; };
    }
    listJobs(pid)
      .then((rows) => { if (alive) setJobs(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[clients] listJobs fallÃ³:', err instanceof Error ? err.message : String(err)); if (alive) setJobs([]); });
    listClients()
      .then((all) => {
        if (!alive) return;
        const fresh = (Array.isArray(all) ? all : []).find((c) => c.id === pid);
        if (fresh) setProfile((prev) => (prev && prev.id === pid ? fresh : prev));
      })
      .catch((err) => { console.warn('[clients] refrescar perfil fallÃ³:', err instanceof Error ? err.message : String(err)); });
    const reload = async () => {
      try {
        const [p, rows, pkgs] = await Promise.all([getClientTechProfile(pid), listClientTechSessions(pid), listClientPackages(pid)]);
        if (!alive) return;
        setTechAllergies(String((p as any)?.allergies_warnings || ''));
        setTechNotes(String((p as any)?.technical_notes || ''));
        setSessions(Array.isArray(rows) ? rows : []);
        setPackages(Array.isArray(pkgs) ? pkgs : []);
      } catch (err) {
        console.warn('[clients] reload ficha fallÃ³:', err instanceof Error ? err.message : String(err));
        if (alive) { setSessions((prev) => Array.isArray(prev) ? prev : []); setPackages((prev) => Array.isArray(prev) ? prev : []); }
      }
    };
    void reload();
    if (auth.profile?.id) {
      void Promise.all([syncTechRecords(auth.profile.id, pid), syncClientPackages(auth.profile.id, pid)])
        .then(() => { if (alive) void reload(); })
        .catch((err) => { console.warn('[clients] sync cloud ficha fallÃ³:', err instanceof Error ? err.message : String(err)); });
    }
    return () => { alive = false; };
  }, [profile?.id, auth.profile?.id, tick]);

  const profileId = profile?.id ?? null;

  useEffect(() => {
    const owner = auth.profile?.id;
    if (!owner || !profileId || tab !== 'consentimientos' || !pf.digitalConsentsEnabled) return;
    let alive = true;
    const load = () => {
      void supabase.from('client_consents')
        .select('id, client_id, client_name, service_name, consent_text, signed_at')
        .eq('owner', owner).eq('client_id', profileId)
        .order('signed_at', { ascending: false }).limit(50)
        .then(({ data, error }) => {
          if (!alive) return;
          if (error) { console.warn('[clients] cargar consentimientos fallÃ³:', error.message); return; }
          setConsents(Array.isArray(data) ? (data as ConsentRow[]) : []);
        });
    };
    load();
    const off = createRealtimeChannel(`consents-${owner}-${profileId}`, (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'client_consents', filter: `owner=eq.${owner}` }, () => { if (alive) load(); })
    );
    return () => { alive = false; try { off?.(); } catch (err) { console.warn('[clients] cleanup consents realtime fallÃ³:', err instanceof Error ? err.message : String(err)); } };
  }, [auth.profile?.id, profileId, tab, pf.digitalConsentsEnabled]);

  useEffect(() => {
    const owner = auth.profile?.id;
    if (!owner || !profileId || tab !== 'giftcards' || !pf.giftCardsEnabled) return;
    let alive = true;
    const load = () => {
      void supabase.from('gift_cards')
        .select('id, code, amount, currency, sender_name, recipient_name, is_redeemed, redeemed_at, expires_at, created_at')
        .eq('owner', owner).order('created_at', { ascending: false }).limit(100)
        .then(({ data, error }) => {
          if (!alive) return;
          if (error) { console.warn('[clients] cargar gift cards fallÃ³:', error.message); return; }
          setGiftCards(Array.isArray(data) ? (data as GiftCardRow[]) : []);
        });
    };
    load();
    const off = createRealtimeChannel(`giftcards-${owner}`, (ch) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'gift_cards', filter: `owner=eq.${owner}` }, () => { if (alive) load(); })
    );
    return () => { alive = false; try { off?.(); } catch (err) { console.warn('[clients] cleanup giftcards realtime fallÃ³:', err instanceof Error ? err.message : String(err)); } };
  }, [auth.profile?.id, profileId, tab, pf.giftCardsEnabled]);

  const openProfile = (c: Client | null) => {
    setTab('historial');
    setProfile(c);
    setGcRecipient(c?.name || '');
    setConsentAccepted(false);
    setConsentMsg(null);
    setGcMsg(null);
    setAiMsg('');
  };

  const saveConsent = async () => {
    const owner = auth.profile?.id;
    if (!profile || !owner || consentBusy) return;
    setConsentMsg(null);
    if (!consentService.trim()) { setConsentMsg({ ok: false, text: 'IndicÃ¡ el servicio o tratamiento al que aplica el consentimiento.' }); return; }
    if (consentText.trim().length < 20) { setConsentMsg({ ok: false, text: 'El texto del consentimiento es demasiado breve.' }); return; }
    if (!consentAccepted) { setConsentMsg({ ok: false, text: 'ConfirmÃ¡ que la clienta leyÃ³ y aceptÃ³ el consentimiento.' }); return; }
    setConsentBusy(true);
    try {
      const { error } = await supabase.from('client_consents').insert({
        owner, client_id: profile.id, client_name: profile.name,
        service_name: consentService.trim(), consent_text: consentText.trim(),
        signed_at: new Date().toISOString(),
      });
      if (error) throw error;
      setConsentService('');
      setConsentAccepted(false);
      setConsentMsg({ ok: true, text: 'Consentimiento guardado con fecha y hora.' });
    } catch (e: any) {
      setConsentMsg({ ok: false, text: e?.message || 'No se pudo guardar el consentimiento.' });
    } finally {
      setConsentBusy(false);
    }
  };

  const emitGiftCard = async () => {
    const owner = auth.profile?.id;
    if (!profile || !owner || gcBusy) return;
    setGcMsg(null);
    const amount = num(gcAmount);
    if (amount <= 0) { setGcMsg({ ok: false, text: 'IngresÃ¡ un importe mayor a 0.' }); return; }
    setGcBusy(true);
    try {
      let lastErr: any = null;
      let createdCode = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = newGiftCode();
        const { error } = await supabase.from('gift_cards').insert({
          owner, code, amount, currency: 'ARS',
          sender_name: gcSender.trim(), recipient_name: gcRecipient.trim() || profile.name,
        });
        if (!error) { lastErr = null; createdCode = code; break; }
        lastErr = error;
        if ((error as any).code !== '23505') break;
      }
      if (lastErr) throw lastErr;
      setGcAmount(''); setGcSender('');
      setGcMsg({ ok: true, text: `Gift Card emitida. CÃ³digo: ${createdCode} (${money(amount)}).` });
    } catch (e: any) {
      setGcMsg({ ok: false, text: e?.message || 'No se pudo emitir la Gift Card.' });
    } finally {
      setGcBusy(false);
    }
  };

  const redeemGift = async (card: GiftCardRow) => {
    const owner = auth.profile?.id;
    if (!owner || gcBusy || card.is_redeemed) return;
    setGcMsg(null);
    if (isExpiredIso(card.expires_at)) {
      setGcMsg({ ok: false, text: 'Esta Gift Card estÃ¡ vencida y no puede canjearse.' });
      return;
    }
    const okConfirm = await confirmCross('Canjear Gift Card', `Â¿ConfirmÃ¡s el canje de la tarjeta ${card.code} por ${money(Number(card.amount))}? Esta acciÃ³n no se puede deshacer.`);
    if (!okConfirm) return;
    setGcBusy(true);
    try {
      const { data, error } = await supabase.from('gift_cards')
        .update({ is_redeemed: true, redeemed_at: new Date().toISOString() })
        .eq('id', card.id).eq('owner', owner).eq('is_redeemed', false)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        setGcMsg({ ok: false, text: 'La tarjeta ya fue canjeada desde otro dispositivo.' });
      } else {
        setGcMsg({ ok: true, text: `Gift Card ${card.code} canjeada por ${money(Number(card.amount))}. AplicÃ¡ ese saldo como forma de pago al cobrar el turno.` });
      }
    } catch (e: any) {
      setGcMsg({ ok: false, text: e?.message || 'No se pudo canjear la Gift Card.' });
    } finally {
      setGcBusy(false);
    }
  };

  const askAiNote = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setAiMsg('');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) { setAiMsg('Tu sesiÃ³n venciÃ³. VolvÃ© a ingresar para usar el Asistente IA.'); return; }
      const promptParts = [
        `Servicio: ${sessService.trim() || 'tratamiento estÃ©tico'}`,
        techAllergies.trim() ? `Alergias/advertencias: ${techAllergies.trim()}` : '',
        sessNotes.trim() ? `Notas previas: ${sessNotes.trim()}` : '',
      ].filter(Boolean);
      const res = await fetch(`${PANEL_URL}/api/app/ai-assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ task: 'technical_notes', prompt: promptParts.join('. ') }),
      });
      const j = await res.json().catch(() => ({} as any));
      if (res.status === 403) {
        await pf.refresh();
        setAiMsg(j?.message || 'El Asistente IA no estÃ¡ incluido en tu plan actual.');
        return;
      }
      if (!res.ok || !j?.ok) { setAiMsg(j?.message || 'No se pudo consultar al Asistente IA.'); return; }
      const text = String(j.result || '').trim();
      if (text) {
        setSessNotes((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
        setAiMsg('Sugerencia agregada a las notas de la sesiÃ³n. Revisala antes de guardar.');
      }
    } catch (e: any) {
      setAiMsg(e?.message || 'No se pudo conectar con el Asistente IA.');
    } finally {
      setAiBusy(false);
    }
  };

  const valid = jobs.filter((j) => !j.voided && j.status === 'done');
  const spent = valid.reduce((a, j) => a + j.price, 0);

  const remove = (client: Client) => {
    void confirmCross('Eliminar clienta', `Se eliminarÃ¡ "${client.name}". Sus trabajos no se borran, pero quedarÃ¡n sin clienta asignada.`).then(async (ok) => {
      if (!ok) return;
      await deleteClient(client.id);
      setProfile(null);
      bump();
    });
  };

  const photoSrc = (v: string | null | undefined) => (v ? (v.includes('/') ? v : photoUri(v)) : null);

  const pickPhoto = async (setter: (v: string | null) => void) => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, allowsEditing: true, aspect: [3, 4] });
      const uri = !r.canceled ? r.assets?.[0]?.uri : null;
      if (uri) setter(uri);
    } catch (err) {
      console.warn('[clients] seleccionar foto fallÃ³:', err instanceof Error ? err.message : String(err));
      Alert.alert('No se pudo abrir la galerÃ­a', 'IntentÃ¡ de nuevo.');
    }
  };

  const saveTechProfile = async () => {
    if (!profile || techSaving) return;
    setTechSaving(true);
    try {
      await saveClientTechProfile({ clientId: profile.id, allergies_warnings: techAllergies.trim(), technical_notes: techNotes.trim() });
      if (auth.profile?.id) await syncTechProfile(auth.profile.id, profile.id, profile.name, techAllergies.trim(), techNotes.trim());
      Alert.alert('Ficha guardada', 'Notas tÃ©cnicas y alertas sincronizadas.');
    } catch (e: any) {
      Alert.alert('No se pudo guardar', e?.message || 'IntentÃ¡ de nuevo.');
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
        serviceName: sessService.trim() || 'SesiÃ³n',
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
      Alert.alert('SesiÃ³n guardada', 'EvoluciÃ³n sincronizada con tu cuenta.');
    } catch (e: any) {
      Alert.alert('No se pudo guardar', e?.message || 'IntentÃ¡ de nuevo.');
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
      Alert.alert('Datos incompletos', 'IngresÃ¡ el nombre del paquete y la cantidad de sesiones.');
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
      Alert.alert('No se pudo guardar', e?.message || 'IntentÃ¡ de nuevo.');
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
          <TouchableOpacity style={S.card} activeOpacity={0.75} onPress={() => openProfile(item)}>
            <Text style={S.title}>{item.name}</Text>
            {item.phone ? <Text style={S.sub}>{item.phone}</Text> : null}
          </TouchableOpacity>
        )}
        ListEmptyComponent={<Text style={[S.sub, { textAlign: 'center', marginTop: 40 }]}>No hay clientas para mostrar.</Text>}
      />

      <Sheet visible={!!profile} title={profile ? profile.name : ''} onClose={() => openProfile(null)}>
        {profile ? (
          <>
            <View style={S.card}>
              {profile.phone ? (
                <View style={[S.row, { gap: 8, marginBottom: 8 }]}>
                  <Phone size={16} strokeWidth={1.6} color={C.sub} />
                  <Text style={{ color: C.text }}>{profile.phone}</Text>
                </View>
              ) : null}
              <Text style={S.label}>Notas tÃ©cnicas</Text>
              <Text style={{ color: C.text, lineHeight: 21 }}>{profile.notes || 'Sin notas.'}</Text>
              <Btn kind="ghost" title="Editar ficha" onPress={() => setForm({ open: true, client: profile })} style={{ marginTop: 14 }} />
              {!pf.isReception ? <Btn kind="danger" title="Eliminar clienta" onPress={() => remove(profile)} style={{ marginTop: 10 }} /> : null}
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
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
              <Chip label="Historial" active={tab === 'historial'} onPress={() => setTab('historial')} />
              <Chip label="Paquetes" active={tab === 'paquetes'} onPress={() => setTab('paquetes')} />
              <Chip label="Ficha tÃ©cnica" active={tab === 'ficha'} onPress={() => setTab('ficha')} />
              <Chip label="Consentimientos" active={tab === 'consentimientos'} onPress={() => setTab('consentimientos')} />
              <Chip label="Gift Cards" active={tab === 'giftcards'} onPress={() => setTab('giftcards')} />
            </View>
            {tab === 'historial' ? (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Trabajos realizados</Text>
                {jobs.length ? jobs.map((j) => <JobRow key={j.id} job={j} onPress={() => setDetail(j)} />) : <Text style={S.sub}>TodavÃ­a no tiene trabajos.</Text>}
              </>
            ) : tab === 'paquetes' ? (
              !pf.sessionPackagesEnabled ? <ModuleGateCard resource="session_packages" style={{ marginHorizontal: 0 }} /> : (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Paquetes y sesiones prepago</Text>
                <View style={S.card}>
                  <Field label="Nombre del paquete" value={pkgName} onChangeText={setPkgName} placeholder="Ej: Pack 6 sesiones" />
                  <Field label="Servicio (opcional)" value={pkgService} onChangeText={setPkgService} placeholder="Ej: gelish, extensiones..." />
                  <Field label="Cantidad de sesiones" value={pkgSessions} onChangeText={setPkgSessions} keyboardType="number-pad" />
                  <Field label="Importe cobrado (opcional)" value={pkgPrice} onChangeText={setPkgPrice} keyboardType="decimal-pad" />
                  <TouchableOpacity onPress={() => setPkgLinkBalance((v) => !v)} style={[S.row, { gap: 8, alignItems: 'center', marginVertical: 10 }]} accessibilityRole="checkbox" accessibilityState={{ checked: pkgLinkBalance }}>
                    <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1, borderColor: C.accent, backgroundColor: pkgLinkBalance ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {pkgLinkBalance ? <Text style={{ color: C.bg, fontSize: 13, fontWeight: '700' }}>âœ“</Text> : null}
                    </View>
                    <Text style={{ color: C.text, flex: 1, fontSize: 13 }}>Registrar el cobro del paquete ahora</Text>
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
                          ? `Paquete completado Â· ${money(Number(pkg.price_paid || 0))} cobrados`
                          : `Quedan ${remaining} sesiones Â· ${money(Number(pkg.price_paid || 0))} cobrados`}
                      </Text>
                      {remaining > 0 ? (
                        <Btn kind="ghost" title="Descontar 1 sesiÃ³n" onPress={() => consumeSession(pkg)} style={{ marginTop: 10 }} />
                      ) : null}
                      {!pkg.synced ? <Text style={[S.small, { marginTop: 6, color: C.sub }]}>Pendiente de sincronizar</Text> : null}
                    </View>
                  );
                }) : <Text style={S.sub}>TodavÃ­a no vendiste paquetes a esta clienta.</Text>}
              </>
              )
            ) : tab === 'ficha' ? (
              !pf.technicalSheetsEnabled ? <ModuleGateCard resource="technical_sheets" style={{ marginHorizontal: 0 }} /> : (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Ficha tÃ©cnica permanente</Text>
                <Field label="Alergias / advertencias" value={techAllergies} onChangeText={setTechAllergies} multiline />
                <Field label="Notas tÃ©cnicas permanentes" value={techNotes} onChangeText={setTechNotes} multiline />
                <Btn kind="ghost" title={techSaving ? 'Guardando...' : 'Guardar ficha tÃ©cnica'} disabled={techSaving} onPress={saveTechProfile} style={{ marginBottom: 16 }} />
                <Text style={[S.h2, { marginVertical: 8 }]}>EvoluciÃ³n (antes / despuÃ©s)</Text>
                <View style={S.card}>
                  <Field label="Servicio" value={sessService} onChangeText={setSessService} placeholder="Ej: extensiones, gelish..." />
                  {pf.aiAssistantEnabled && !pf.isReception ? (
                    <View style={{ marginBottom: 10 }}>
                      <Btn kind="ghost" title={aiBusy ? 'Consultando Asistente IA...' : 'Sugerir nota tÃ©cnica con IA'} icon={<Sparkles size={16} color={C.accent} />} disabled={aiBusy} onPress={askAiNote} />
                      {aiMsg ? <Text style={[S.small, { marginTop: 6, color: C.accent2 }]}>{aiMsg}</Text> : null}
                    </View>
                  ) : null}
                  <Field label="Notas de la sesiÃ³n" value={sessNotes} onChangeText={setSessNotes} multiline />
                  <View style={[S.row, { gap: 10, marginVertical: 10 }]}>
                    <TouchableOpacity style={[S.row, { flex: 1, gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border }]} onPress={() => pickPhoto(setBeforePhoto)}>
                      <Camera size={18} color={C.accent} />
                      <Text style={{ color: C.text, fontSize: 13 }}>Antes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[S.row, { flex: 1, gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border }]} onPress={() => pickPhoto(setAfterPhoto)}>
                      <ImageIcon size={18} color={C.accent} />
                      <Text style={{ color: C.text, fontSize: 13 }}>DespuÃ©s</Text>
                    </TouchableOpacity>
                  </View>
                  {beforePhoto || afterPhoto ? (
                    <View style={[S.row, { gap: 10, marginBottom: 10 }]}>
                      {beforePhoto ? <Image source={{ uri: beforePhoto }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                      {afterPhoto ? <Image source={{ uri: afterPhoto }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                    </View>
                  ) : null}
                  <Btn title={sessBusy ? 'Guardando...' : 'Guardar sesiÃ³n'} disabled={sessBusy} onPress={saveSession} />
                </View>
                {sessions.length ? sessions.map((s) => (
                  <View key={s.id} style={S.card}>
                    <View style={[S.row, { justifyContent: 'space-between' }]}>
                      <Text style={S.title}>{s.service_name || 'SesiÃ³n'}</Text>
                      <Text style={S.small}>{fmtDT(s.session_date)}</Text>
                    </View>
                    {s.technical_notes ? <Text style={{ color: C.text, marginTop: 6 }}>{s.technical_notes}</Text> : null}
                    <View style={[S.row, { gap: 10, marginTop: 10 }]}>
                      {s.before_photo ? <Image source={{ uri: photoSrc(s.before_photo)! }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                      {s.after_photo ? <Image source={{ uri: photoSrc(s.after_photo)! }} style={{ flex: 1, aspectRatio: 1, borderRadius: 10 }} /> : null}
                    </View>
                    {!s.synced ? <Text style={[S.small, { marginTop: 6, color: C.sub }]}>Pendiente de sincronizar</Text> : null}
                  </View>
                )) : <Text style={S.sub}>TodavÃ­a no registraste sesiones de evoluciÃ³n.</Text>}
              </>
              )
            ) : tab === 'consentimientos' ? (
              !pf.digitalConsentsEnabled ? <ModuleGateCard resource="digital_consents" style={{ marginHorizontal: 0 }} /> : (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Consentimientos informados</Text>
                <View style={S.card}>
                  <Field label="Servicio / tratamiento" value={consentService} onChangeText={setConsentService} placeholder="Ej: extensiones de pestaÃ±as, gelish..." />
                  <Field label="Texto del consentimiento" value={consentText} onChangeText={setConsentText} multiline numberOfLines={5} />
                  <TouchableOpacity onPress={() => setConsentAccepted((v) => !v)} style={[S.row, { gap: 8, alignItems: 'center', marginVertical: 10 }]} accessibilityRole="checkbox" accessibilityState={{ checked: consentAccepted }}>
                    <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1, borderColor: C.accent, backgroundColor: consentAccepted ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {consentAccepted ? <Text style={{ color: C.bg, fontSize: 13, fontWeight: '700' }}>âœ“</Text> : null}
                    </View>
                    <Text style={{ color: C.text, flex: 1, fontSize: 13 }}>La clienta leyÃ³ y acepta el consentimiento informado</Text>
                  </TouchableOpacity>
                  {consentMsg ? <Text style={[S.small, { marginBottom: 8, color: consentMsg.ok ? C.ok : C.danger }]}>{consentMsg.text}</Text> : null}
                  <Btn title={consentBusy ? 'Guardando...' : 'Registrar consentimiento'} disabled={consentBusy} onPress={saveConsent} />
                </View>
                {consents.length ? consents.map((c) => (
                  <View key={c.id} style={S.card}>
                    <View style={[S.row, { justifyContent: 'space-between', gap: 8 }]}>
                      <Text style={[S.title, { flex: 1 }]}>{c.service_name || 'Consentimiento'}</Text>
                      <Text style={S.small}>{c.signed_at ? fmtDT(c.signed_at) : ''}</Text>
                    </View>
                    {c.consent_text ? <Text style={[S.small, { color: C.text, marginTop: 6, lineHeight: 19 }]}>{c.consent_text}</Text> : null}
                  </View>
                )) : <Text style={S.sub}>TodavÃ­a no hay consentimientos registrados para esta clienta.</Text>}
              </>
              )
            ) : (
              !pf.giftCardsEnabled ? <ModuleGateCard resource="gift_cards" style={{ marginHorizontal: 0 }} /> : (
              <>
                <Text style={[S.h2, { marginVertical: 8 }]}>Gift Cards del estudio</Text>
                <View style={S.card}>
                  <Text style={[S.label, { marginBottom: 8 }]}>Emitir nueva Gift Card</Text>
                  <Field label="Importe ($)" value={gcAmount} onChangeText={setGcAmount} keyboardType="decimal-pad" placeholder="Ej: 15000" />
                  <Field label="Destinataria" value={gcRecipient} onChangeText={setGcRecipient} placeholder={profile.name} />
                  <Field label="QuiÃ©n la regala (opcional)" value={gcSender} onChangeText={setGcSender} />
                  {gcMsg ? <Text style={[S.small, { marginBottom: 8, color: gcMsg.ok ? C.ok : C.danger }]}>{gcMsg.text}</Text> : null}
                  <Btn title={gcBusy ? 'Procesando...' : 'Emitir Gift Card'} disabled={gcBusy} onPress={emitGiftCard} />
                </View>
                <View style={[S.row, { paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, gap: 8, marginBottom: 12 }]}>
                  <Search size={16} color={C.sub} />
                  <TextInput value={gcQuery} onChangeText={setGcQuery} placeholder="Buscar por cÃ³digo, destinataria o remitente" placeholderTextColor={C.sub} style={{ flex: 1, paddingVertical: 12, color: C.text, fontSize: 14 }} />
                </View>
                {(() => {
                  const qNorm = gcQuery.trim().toLowerCase();
                  const filtered = giftCards.filter((g) => !qNorm || g.code.toLowerCase().includes(qNorm) || (g.recipient_name || '').toLowerCase().includes(qNorm) || (g.sender_name || '').toLowerCase().includes(qNorm));
                  if (!filtered.length) return <Text style={S.sub}>No hay Gift Cards para mostrar.</Text>;
                  return filtered.map((g) => {
                    const expired = isExpiredIso(g.expires_at);
                    return (
                      <View key={g.id} style={S.card}>
                        <View style={[S.row, { justifyContent: 'space-between', gap: 8 }]}>
                          <Text style={S.title}>{g.code}</Text>
                          <Text style={S.amount}>{money(Number(g.amount || 0))}</Text>
                        </View>
                        <Text style={[S.small, { marginTop: 4 }]}>
                          {g.is_redeemed
                            ? `Canjeada ${g.redeemed_at ? `el ${fmtDT(g.redeemed_at)}` : ''}`
                            : expired ? 'Vencida' : 'Disponible para canjear'}
                        </Text>
                        {(g.recipient_name || g.sender_name) ? (
                          <Text style={[S.small, { marginTop: 4 }]}>{g.recipient_name ? `Para: ${g.recipient_name}` : ''}{g.sender_name ? ` Â· De: ${g.sender_name}` : ''}</Text>
                        ) : null}
                        {!g.is_redeemed && !expired ? <Btn kind="ghost" title="Canjear Gift Card" disabled={gcBusy} onPress={() => redeemGift(g)} style={{ marginTop: 10 }} /> : null}
                      </View>
                    );
                  });
                })()}
              </>
              )
            )}
          </>
        ) : null}
      </Sheet>
      <ClientForm key={form.open ? String(form.client?.id ?? 'new') : 'closed'} client={form.client} visible={form.open} onClose={() => setForm({ open: false, client: null })} />
      <JobDetail job={detail} onClose={() => setDetail(null)} />
    </View>
  );
}

