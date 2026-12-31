import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { Plus, Minus, Settings as Gear } from 'lucide-react-native';
import { C } from '../theme';
import { money, num, fmtDate, periodRange, allocateQuota, Period, safeDate } from '../utils';
import { ServiceFull, Supply, Settings as Cfg, listServices, listSupplies, saveService, deleteService, balanceJobs, getSettings, saveSettings } from '../db';
import { S, DataCtx, Header, Btn, Field, Chip, Sheet, pickDate } from '../ui';
import SettingsSheet from './Settings';
import { AuthCtx } from '../auth';
import { supabase } from '../cloud';
import { usePlanFeatures } from '../entitlements';

function ServiceForm({ service, visible, onClose }: { service: ServiceFull | null; visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const { profile } = useContext(AuthCtx);
  const [name, setName] = useState(service ? service.name : '');
  const [price, setPrice] = useState(service ? String(service.price) : '');
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [uses, setUses] = useState<Record<number, number>>(() => {
    const u: Record<number, number> = {};
    const recipe = Array.isArray(service?.recipe) ? service.recipe : [];
    recipe.forEach((r) => { if (r && Number.isFinite(Number((r as any).supply_id))) u[Number((r as any).supply_id)] = Math.max(0, Number((r as any).uses) || 0); });
    return u;
  });

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    listSupplies()
      .then((rows) => { if (alive) setSupplies(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[balance] listSupplies falló:', err instanceof Error ? err.message : String(err)); if (alive) setSupplies([]); });
    return () => { alive = false; };
  }, [visible]);

  const step = (id: number, d: number) => setUses((c) => ({ ...c, [id]: Math.max(0, (Number(c[id]) || 0) + d) }));
  const safeSupplies = Array.isArray(supplies) ? supplies : [];
  const cost = safeSupplies.reduce((a, s) => a + (Number(uses[s.id]) || 0) * (Number(s.uses_total) > 0 ? Number(s.cost) / Number(s.uses_total) : 0), 0);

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
    const recipe = safeSupplies.map((s) => ({ supply_id: s.id, uses: Number(uses[s.id]) || 0 })).filter((r) => r.uses > 0);
    const nextName = name.trim();
    const nextPrice = num(price);
    await saveService({ id: service ? service.id : undefined, name: nextName, price: nextPrice }, recipe);
    try {
      const saved = (await listServices()).find((x) => x.name === nextName && Number(x.price) === Number(nextPrice) && (!service?.id || x.id === service.id)) || (service?.id ? { id: service.id } : null);
      const localId = (saved as any)?.id ?? service?.id;
      if (localId) await syncPublicService(Number(localId), nextName, nextPrice);
    } catch (err) {
      console.warn('[balance] syncPublicService falló:', err instanceof Error ? err.message : String(err));
      Alert.alert('Guardado local OK', 'El servicio se guardó en la app, pero no se pudo actualizar la web pública. Revisá la conexión e intentá sincronizar.');
    }
    bump();
    onClose();
  };
  const remove = () =>
    Alert.alert('Eliminar servicio', 'Los trabajos ya hechos se conservan. También se quitará de la web de turnos.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar', style: 'destructive', onPress: async () => {
          if (!service) return;
          try {
            await deleteService(service.id);
            try { await deletePublicService(service.id); } catch (err) { console.warn('[balance] deletePublicService falló:', err instanceof Error ? err.message : String(err)); }
            bump();
            onClose();
          } catch (err) {
            console.warn('[balance] eliminar servicio falló:', err instanceof Error ? err.message : String(err));
            Alert.alert('No se pudo eliminar', 'Intentá de nuevo.');
          }
        }
      },
    ]);

  return (
    <Sheet visible={visible} title={service ? 'Editar servicio' : 'Nuevo servicio'} onClose={onClose} footer={<Btn title="Guardar" onPress={save} />}>
      <Field label="Nombre" value={name} onChangeText={setName} />
      <Field label="Precio de venta ($)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      <Text style={S.label}>Receta: usos de cada insumo por trabajo</Text>
      {safeSupplies.map((s) => (
        <View key={s.id} style={[S.card, S.row, { justifyContent: 'space-between', paddingVertical: 10, marginBottom: 8 }]}>
          <Text style={{ color: C.text, flex: 1 }}>{String(s.name || '')}</Text>
          <View style={[S.row, { gap: 14 }]}>
            <TouchableOpacity onPress={() => step(s.id, -1)}><Minus size={20} strokeWidth={1.6} color={C.sub} /></TouchableOpacity>
            <Text style={{ minWidth: 20, textAlign: 'center', color: C.text, fontWeight: '600' }}>{Number(uses[s.id]) || 0}</Text>
            <TouchableOpacity onPress={() => step(s.id, 1)}><Plus size={20} strokeWidth={1.6} color={C.accent} /></TouchableOpacity>
          </View>
        </View>
      ))}
      {!safeSupplies.length ? <Text style={S.sub}>Primero cargá insumos en la pestaña Insumos.</Text> : null}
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
  useEffect(() => {
    let alive = true;
    listServices()
      .then((rows) => { if (alive) setList(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[balance] listServices falló:', err instanceof Error ? err.message : String(err)); if (alive) setList([]); });
    return () => { alive = false; };
  }, [tick]);
  const safeList = Array.isArray(list) ? list : [];
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
      <Btn title="Nuevo servicio" icon={<Plus size={18} color="#fff" />} onPress={() => setForm({ open: true, service: null })} style={{ marginBottom: 14 }} />
      {safeList.map((s) => (
        <TouchableOpacity key={s.id} activeOpacity={0.75} style={S.card} onPress={() => setForm({ open: true, service: s })}>
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={S.title}>{String(s.name || '')}</Text>
            <Text style={S.amount}>{money(Number(s.price) || 0)}</Text>
          </View>
          <Text style={[S.sub, { marginTop: 6 }]}>Materiales {money(Number(s.cost) || 0)} · Ganancia base {money((Number(s.price) || 0) - (Number(s.cost) || 0))}</Text>
        </TouchableOpacity>
      ))}
      {!safeList.length ? <Text style={[S.sub, { textAlign: 'center', marginTop: 30 }]}>Sin servicios. Creá el primero para poder cargar trabajos.</Text> : null}
      {form.open ? <ServiceForm key={String(form.service?.id ?? 'new')} service={form.service} visible={form.open} onClose={() => setForm({ open: false, service: null })} /> : null}
    </ScrollView>
  );
}

const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: 'week', label: 'Esta semana' },
  { key: 'month', label: 'Este mes' },
  { key: 'custom', label: 'Rango' },
];

function BalanceView() {
  const { tick } = useContext(DataCtx);
  const pf = usePlanFeatures();
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(new Date());
  const [to, setTo] = useState(new Date());
  const [jobs, setJobs] = useState<{ date: string; price: number; cost: number; payment_method: any; staff_id: string | null; staff_name: string; commission_amount: number }[]>([]);
  const [cfg, setCfg] = useState<Cfg>({ target: 150000, mode: 'priority', pct: 30 });
  const [targetTxt, setTargetTxt] = useState('150000');
  const [pctTxt, setPctTxt] = useState('30');

  useEffect(() => {
    let alive = true;
    balanceJobs()
      .then((rows) => { if (alive) setJobs(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[balance] balanceJobs falló:', err instanceof Error ? err.message : String(err)); if (alive) setJobs([]); });
    getSettings()
      .then((c) => {
        if (!alive) return;
        const safe = c && typeof c === 'object' ? c : { target: 150000, mode: 'priority' as const, pct: 30 };
        const target = Number.isFinite(Number((safe as any).target)) ? Number((safe as any).target) : 150000;
        const pct = Number.isFinite(Number((safe as any).pct)) ? Number((safe as any).pct) : 30;
        const mode = (safe as any).mode === 'percent' ? 'percent' : 'priority';
        setCfg({ target, pct, mode });
        setTargetTxt(String(target));
        setPctTxt(String(pct));
      })
      .catch((err) => { console.warn('[balance] getSettings falló:', err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [tick]);

  const persist = (next: Cfg) => {
    const safeNext = {
      target: Math.max(0, Number.isFinite(Number(next?.target)) ? Number(next.target) : 0),
      pct: Math.min(100, Math.max(0, Number.isFinite(Number(next?.pct)) ? Number(next.pct) : 0)),
      mode: next?.mode === 'percent' ? 'percent' as const : 'priority' as const,
    };
    setCfg(safeNext);
    void saveSettings(safeNext).catch((err) => { console.warn('[balance] saveSettings falló:', err instanceof Error ? err.message : String(err)); });
  };

  const calc = useMemo(() => {
    const safeJobs = Array.isArray(jobs) ? jobs : [];
    const alloc = allocateQuota(safeJobs, cfg.mode, cfg.target, cfg.pct);
    const [a, b] = periodRange(period, safeDate(from), safeDate(to));
    const inRange = alloc.filter((j) => {
      const t = new Date(String(j?.date || '')).getTime();
      return Number.isFinite(t) && t >= a.getTime() && t < b.getTime();
    });
    const gross = inRange.reduce((x, j) => x + (Number(j?.price) || 0), 0);
    const cost = inRange.reduce((x, j) => x + (Number(j?.cost) || 0), 0);
    const quota = inRange.reduce((x, j) => x + (Number(j?.quota) || 0), 0);
    const commission = inRange.reduce((x, j: any) => x + (Number(j?.commission_amount) || 0), 0);
    const [ma, mb] = periodRange('month', safeDate(from), safeDate(to));
    const monthQuota = alloc.filter((j) => {
      const t = new Date(String(j?.date || '')).getTime();
      return Number.isFinite(t) && t >= ma.getTime() && t < mb.getTime();
    }).reduce((x, j) => x + (Number(j?.quota) || 0), 0);
    const byStaff = new Map<string, { name: string; jobs: number; gross: number; commission: number }>();
    for (const j of inRange as any[]) {
      const key = String(j?.staff_id || '__none__');
      const row = byStaff.get(key) || { name: String(j?.staff_name || 'Sin asignar'), jobs: 0, gross: 0, commission: 0 };
      row.jobs += 1; row.gross += Number(j?.price || 0); row.commission += Number(j?.commission_amount || 0);
      byStaff.set(key, row);
    }
    const staffRows = Array.from(byStaff.values()).filter((r) => r.name !== 'Sin asignar' || r.commission > 0);
    return { gross, cost, quota, commission, net: gross - cost - quota - commission, monthQuota, staffRows };
  }, [jobs, cfg, period, from, to]);

  const progress = cfg.target > 0 ? Math.min(Math.max(0, calc.monthQuota) / Math.max(1, cfg.target), 1) : 0;
  const safeFromIso = safeDate(from).toISOString();
  const safeToIso = safeDate(to).toISOString();

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PERIODS.map((p) => <Chip key={p.key} label={p.label} active={period === p.key} onPress={() => setPeriod(p.key)} />)}
      </View>
      {period === 'custom' ? (
        <View style={[S.row, { gap: 10, marginBottom: 12 }]}>
          <Btn kind="ghost" title={`Desde ${fmtDate(safeFromIso)}`} onPress={() => pickDate(safeDate(from), (d) => setFrom(safeDate(d)))} style={{ flex: 1 }} />
          <Btn kind="ghost" title={`Hasta ${fmtDate(safeToIso)}`} onPress={() => pickDate(safeDate(to), (d) => setTo(safeDate(d)))} style={{ flex: 1 }} />
        </View>
      ) : null}

      {pf.advancedReports ? (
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
      {!pf.advancedReports ? (
        <View style={[S.card, { borderColor: C.accent }]}>
          <Text style={S.title}>Reportes avanzados y rentabilidad</Text>
          <Text style={[S.sub, { marginTop: 8, lineHeight: 19 }]}>Tu plan actual muestra los ingresos brutos cobrados. Para ver costos de insumos, comisiones, cuota de inversión y ganancia neta real, mejorá tu plan.</Text>
          <Btn title="Ver planes y desbloquear reportes" onPress={() => { try { pf.openUpgrade?.('advanced_reports'); } catch (err) { console.warn('[balance] openUpgrade falló:', err instanceof Error ? err.message : String(err)); } }} style={{ marginTop: 14 }} />
        </View>
      ) : (
        <>
          <View style={S.card}><Text style={S.small}>(-) Costo de insumos gastados</Text><Text style={S.big}>{money(calc.cost)}</Text></View>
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
                  <Text style={S.title}>{String(r.name || 'Sin asignar')}</Text>
                  <Text style={S.amount}>{money(Number(r.commission) || 0)}</Text>
                </View>
                <Text style={S.small}>{Number(r.jobs) || 0} turnos · Generado {money(Number(r.gross) || 0)} · Comisión a pagar {money(Number(r.commission) || 0)}</Text>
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
      {settings ? <SettingsSheet visible={settings} onClose={() => setSettings(false)} /> : null}
    </View>
  );
}
