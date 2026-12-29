import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { Plus, Minus, Settings as Gear } from 'lucide-react-native';
import { C } from '../theme';
import { money, num, fmtDate, periodRange, allocateQuota, Period } from '../utils';
import { ServiceFull, Supply, Settings as Cfg, listServices, listSupplies, saveService, deleteService, balanceJobs, getSettings, saveSettings } from '../db';
import { S, DataCtx, Header, Btn, Field, Chip, Sheet, pickDate } from '../ui';
import SettingsSheet from './Settings';
import { AuthCtx } from '../auth';
import { supabase } from '../cloud';
import { usePlanFeatures } from '../entitlements';

/* ---------- Catálogo ---------- */
function ServiceForm({ service, visible, onClose }: { service: ServiceFull | null; visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const { profile } = useContext(AuthCtx);
  const [name, setName] = useState(service ? service.name : '');
  const [price, setPrice] = useState(service ? String(service.price) : '');
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [uses, setUses] = useState<Record<number, number>>(() => {
    const u: Record<number, number> = {};
    if (service) service.recipe.forEach((r) => { u[r.supply_id] = r.uses; });
    return u;
  });

  useEffect(() => {
    if (visible) listSupplies().then(setSupplies);
  }, [visible]);

  const step = (id: number, d: number) => setUses((c) => ({ ...c, [id]: Math.max(0, (c[id] || 0) + d) }));
  const cost = supplies.reduce((a, s) => a + (uses[s.id] || 0) * (s.uses_total > 0 ? s.cost / s.uses_total : 0), 0);

  const syncPublicService = async (localId: number, nextName: string, nextPrice: number) => {
    if (!profile) return;
    const { error } = await supabase.from('public_services').upsert({ owner: profile.id, local_id: localId, name: nextName.trim().slice(0, 80), price: nextPrice }, { onConflict: 'owner,local_id' });
    if (error) throw error;
  };
  const deletePublicService = async (localId: number) => {
    if (!profile) return;
    const { error } = await supabase.from('public_services').delete().eq('owner', profile.id).eq('local_id', localId);
    if (error) throw error;
  };
  const save = async () => {
    if (!name.trim()) return Alert.alert('Falta el nombre');
    const recipe = supplies.map((s) => ({ supply_id: s.id, uses: uses[s.id] || 0 })).filter((r) => r.uses > 0);
    const nextName = name.trim();
    const nextPrice = num(price);
    await saveService({ id: service ? service.id : undefined, name: nextName, price: nextPrice }, recipe);
    try {
      const saved = (await listServices()).find((x) => x.name === nextName && Number(x.price) === Number(nextPrice) && (!service?.id || x.id === service.id)) || (service?.id ? { id: service.id } : null);
      const localId = (saved as any)?.id ?? service?.id;
      if (localId) await syncPublicService(Number(localId), nextName, nextPrice);
    } catch {
      Alert.alert('Guardado local OK', 'El servicio se guardó en la app, pero no se pudo actualizar la web pública. Revisá la conexión e intentá sincronizar.');
    }
    bump();
    onClose();
  };
  const remove = () =>
    Alert.alert('Eliminar servicio', 'Los trabajos ya hechos se conservan. También se quitará de la web de turnos.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: async () => { if (!service) return; await deleteService(service.id); try { await deletePublicService(service.id); } catch {} bump(); onClose(); } },
    ]);

  return (
    <Sheet visible={visible} title={service ? 'Editar servicio' : 'Nuevo servicio'} onClose={onClose} footer={<Btn title="Guardar" onPress={save} />}>
      <Field label="Nombre" value={name} onChangeText={setName} />
      <Field label="Precio de venta ($)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      <Text style={S.label}>Receta: usos de cada insumo por trabajo</Text>
      {supplies.map((s) => (
        <View key={s.id} style={[S.card, S.row, { justifyContent: 'space-between', paddingVertical: 10, marginBottom: 8 }]}>
          <Text style={{ color: C.text, flex: 1 }}>{s.name}</Text>
          <View style={[S.row, { gap: 14 }]}>
            <TouchableOpacity onPress={() => step(s.id, -1)}><Minus size={20} strokeWidth={1.6} color={C.sub} /></TouchableOpacity>
            <Text style={{ minWidth: 20, textAlign: 'center', color: C.text, fontWeight: '600' }}>{uses[s.id] || 0}</Text>
            <TouchableOpacity onPress={() => step(s.id, 1)}><Plus size={20} strokeWidth={1.6} color={C.accent} /></TouchableOpacity>
          </View>
        </View>
      ))}
      {!supplies.length ? <Text style={S.sub}>Primero cargá insumos en la pestaña Insumos.</Text> : null}
      <View style={[S.card, { marginTop: 8 }]}>
        <View style={[S.row, { justifyContent: 'space-between' }]}><Text style={S.sub}>Costo de materiales</Text><Text style={S.title}>{money(cost)}</Text></View>
        <View style={[S.row, { justifyContent: 'space-between', marginTop: 6 }]}><Text style={S.sub}>Ganancia base</Text><Text style={S.title}>{money(num(price) - cost)}</Text></View>
      </View>
      {service ? <Btn kind="danger" title="Eliminar servicio" onPress={remove} style={{ marginTop: 16 }} /> : null}
    </Sheet>
  );
}

function Catalog() {
  const { tick } = useContext(DataCtx);
  const [list, setList] = useState<ServiceFull[]>([]);
  const [form, setForm] = useState<{ open: boolean; service: ServiceFull | null }>({ open: false, service: null });
  useEffect(() => { listServices().then(setList); }, [tick]);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <Btn title="Nuevo servicio" icon={<Plus size={18} color="#fff" />} onPress={() => setForm({ open: true, service: null })} style={{ marginBottom: 14 }} />
      {list.map((s) => (
        <TouchableOpacity key={s.id} activeOpacity={0.75} style={S.card} onPress={() => setForm({ open: true, service: s })}>
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={S.title}>{s.name}</Text>
            <Text style={S.amount}>{money(s.price)}</Text>
          </View>
          <Text style={[S.sub, { marginTop: 6 }]}>Materiales {money(s.cost)} · Ganancia base {money(s.price - s.cost)}</Text>
        </TouchableOpacity>
      ))}
      {!list.length ? <Text style={[S.sub, { textAlign: 'center', marginTop: 30 }]}>Sin servicios. Creá el primero para poder cargar trabajos.</Text> : null}
      <ServiceForm key={form.open ? String(form.service?.id ?? 'new') : 'closed'} service={form.service} visible={form.open} onClose={() => setForm({ open: false, service: null })} />
    </ScrollView>
  );
}

/* ---------- Balance y cuota ---------- */
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: 'week', label: 'Esta semana' },
  { key: 'month', label: 'Este mes' },
  { key: 'custom', label: 'Rango' },
];

function BalanceView() {
  const { tick } = useContext(DataCtx);
  const { advancedReports, openUpgrade } = usePlanFeatures();
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(new Date());
  const [to, setTo] = useState(new Date());
  const [jobs, setJobs] = useState<{ date: string; price: number; cost: number; payment_method: any; staff_id: string | null; staff_name: string; commission_amount: number }[]>([]);
  const [cfg, setCfg] = useState<Cfg>({ target: 150000, mode: 'priority', pct: 30 });
  const [targetTxt, setTargetTxt] = useState('150000');
  const [pctTxt, setPctTxt] = useState('30');

  useEffect(() => {
    balanceJobs().then(setJobs);
    getSettings().then((c) => { setCfg(c); setTargetTxt(String(c.target)); setPctTxt(String(c.pct)); });
  }, [tick]);

  const persist = (next: Cfg) => { setCfg(next); saveSettings(next); };

  const calc = useMemo(() => {
    const alloc = allocateQuota(jobs, cfg.mode, cfg.target, cfg.pct);
    const [a, b] = periodRange(period, from, to);
    const inRange = alloc.filter((j) => j.date >= a.toISOString() && j.date < b.toISOString());
    const gross = inRange.reduce((x, j) => x + j.price, 0);
    const cost = inRange.reduce((x, j) => x + j.cost, 0);
    const quota = inRange.reduce((x, j) => x + j.quota, 0);
    const commission = inRange.reduce((x, j: any) => x + Number(j.commission_amount || 0), 0);
    const [ma, mb] = periodRange('month', from, to);
    const monthQuota = alloc.filter((j) => j.date >= ma.toISOString() && j.date < mb.toISOString()).reduce((x, j) => x + j.quota, 0);
    const byStaff = new Map<string, { name: string; jobs: number; gross: number; commission: number }>();
    for (const j of inRange as any[]) {
      const key = j.staff_id || '__none__';
      const row = byStaff.get(key) || { name: j.staff_name || 'Sin asignar', jobs: 0, gross: 0, commission: 0 };
      row.jobs += 1; row.gross += Number(j.price || 0); row.commission += Number(j.commission_amount || 0);
      byStaff.set(key, row);
    }
    const staffRows = Array.from(byStaff.values()).filter((r) => r.name !== 'Sin asignar' || r.commission > 0);
    return { gross, cost, quota, commission, net: gross - cost - quota - commission, monthQuota, staffRows };
  }, [jobs, cfg, period, from, to]);

  const progress = cfg.target > 0 ? Math.min(calc.monthQuota / cfg.target, 1) : 0;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PERIODS.map((p) => <Chip key={p.key} label={p.label} active={period === p.key} onPress={() => setPeriod(p.key)} />)}
      </View>
      {period === 'custom' ? (
        <View style={[S.row, { gap: 10, marginBottom: 12 }]}>
          <Btn kind="ghost" title={`Desde ${fmtDate(from.toISOString())}`} onPress={() => pickDate(from, setFrom)} style={{ flex: 1 }} />
          <Btn kind="ghost" title={`Hasta ${fmtDate(to.toISOString())}`} onPress={() => pickDate(to, setTo)} style={{ flex: 1 }} />
        </View>
      ) : null}

      {advancedReports ? (
      <View style={S.card}>
        <Text style={S.title}>Cuota de inversión del mes</Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, marginVertical: 12, overflow: 'hidden' }}>
          <View style={{ width: `${progress * 100}%`, height: 8, backgroundColor: C.accent }} />
        </View>
        <Text style={S.sub}>
          Recaudado {money(calc.monthQuota)} de {money(cfg.target)} · {progress >= 1 ? 'cuota cubierta' : `faltan ${money(Math.max(cfg.target - calc.monthQuota, 0))}`}
        </Text>
        <View style={{ height: 16 }} />
        <Field
          label="Monto objetivo mensual ($)"
          value={targetTxt}
          onChangeText={setTargetTxt}
          onEndEditing={() => persist({ ...cfg, target: num(targetTxt) })}
          keyboardType="decimal-pad"
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Chip label="Prioridad" active={cfg.mode === 'priority'} onPress={() => persist({ ...cfg, mode: 'priority' })} />
          <Chip label="Porcentaje" active={cfg.mode === 'percent'} onPress={() => persist({ ...cfg, mode: 'percent' })} />
        </View>
        {cfg.mode === 'percent' ? (
          <Field label="% apartado de cada trabajo (sobre lo que queda tras insumos)" value={pctTxt} onChangeText={setPctTxt} onEndEditing={() => persist({ ...cfg, pct: Math.min(num(pctTxt), 100) })} keyboardType="decimal-pad" />
        ) : (
          <Text style={S.small}>Lo que queda libre tras los insumos cubre primero la cuota; recién después suma a la ganancia.</Text>
        )}
      </View>
      ) : null}

      <View style={S.card}><Text style={S.small}>Ingresos brutos</Text><Text style={S.big}>{money(calc.gross)}</Text></View>
      {!advancedReports ? (
        <View style={[S.card, { borderColor: C.accent }]}>
          <Text style={S.title}>Reportes avanzados y rentabilidad</Text>
          <Text style={[S.sub, { marginTop: 8, lineHeight: 19 }]}>Tu plan actual muestra los ingresos brutos cobrados. Para ver costos de insumos, comisiones, cuota de inversión y ganancia neta real, mejorá tu plan.</Text>
          <Btn title="Ver planes y desbloquear reportes" onPress={() => openUpgrade('advanced_reports')} style={{ marginTop: 14 }} />
        </View>
      ) : (
      <>
      <View style={S.card}><Text style={S.small}>(−) Costo de insumos gastados</Text><Text style={S.big}>{money(calc.cost)}</Text></View>
            <View style={S.card}><Text style={S.small}>(-) Comisiones de equipo</Text><Text style={S.big}>{money(calc.commission)}</Text></View>
      <View style={[S.card, { borderColor: C.accent }]}>
        <Text style={S.small}>(=) Ganancia neta real a favor</Text>
        <Text style={[S.big, { color: calc.net < 0 ? C.danger : C.text }]}>{money(calc.net)}</Text>
      </View>
      <View style={S.card}>
        <Text style={S.title}>Liquidación de equipo / comisiones</Text>
        <Text style={[S.small, { marginBottom: 8 }]}>Período seleccionado. La comisión se calcula al realizar/cobrar el turno.</Text>
        {calc.staffRows.length ? calc.staffRows.map((r) => (
          <View key={r.name} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border }}>
            <View style={[S.row, { justifyContent: 'space-between' }]}>
              <Text style={S.title}>{r.name}</Text>
              <Text style={S.amount}>{money(r.commission)}</Text>
            </View>
            <Text style={S.small}>{r.jobs} turnos · Generado {money(r.gross)} · Comisión a pagar {money(r.commission)}</Text>
          </View>
        )) : <Text style={S.sub}>No hay comisiones registradas en este período.</Text>}
      </View>
      </>
      )}
    </ScrollView>
  );
}

export default function Balance() {
  const pf = usePlanFeatures();
  const [sub, setSub] = useState<'catalog' | 'balance'>('balance');
  const [settings, setSettings] = useState(false);
  if (pf.mode === 'reception') return null;
  return (
    <View style={S.screen}>
      <Header title="Servicios y balance" right={<TouchableOpacity onPress={() => setSettings(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Ajustes de balance" accessibilityRole="button"><Gear size={24} strokeWidth={1.6} color={C.text} /></TouchableOpacity>} />
      <View style={{ flexDirection: 'row', paddingHorizontal: 20 }}>
        <Chip label="Balance y cuota" active={sub === 'balance'} onPress={() => setSub('balance')} />
        <Chip label="Catálogo de servicios" active={sub === 'catalog'} onPress={() => setSub('catalog')} />
      </View>
      {sub === 'balance' ? <BalanceView /> : <Catalog />}
      <SettingsSheet visible={settings} onClose={() => setSettings(false)} />
    </View>
  );
}
