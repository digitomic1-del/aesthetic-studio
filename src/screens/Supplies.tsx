import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert } from 'react-native';
import { Plus, RefreshCw } from 'lucide-react-native';
import { C } from '../theme';
import { money, num } from '../utils';
import { Supply, listSupplies, saveSupply, deleteSupply, restockSupply } from '../db';
import { S, DataCtx, Header, Btn, Field, Sheet } from '../ui';
import { usePlanFeatures } from '../entitlements';

const unitCost = (s: Supply) => {
  const uses = Number(s?.uses_total);
  const cost = Number(s?.cost);
  return uses > 0 && Number.isFinite(uses) && Number.isFinite(cost) ? cost / uses : 0;
};
const fmtN = (n: unknown) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 100) / 100);
};

function SupplyForm({ supply, visible, onClose }: { supply: Supply | null; visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const { isReception } = usePlanFeatures();
  const [name, setName] = useState(supply ? supply.name : '');
  const [cost, setCost] = useState(supply ? String(supply.cost) : '');
  const [uses, setUses] = useState(supply ? String(supply.uses_total) : '');
  const [stock, setStock] = useState(supply ? String(supply.stock) : '');
  const [minStock, setMinStock] = useState(supply ? String(supply.min_stock || 0) : '0');

  const save = async () => {
    if (!name.trim()) return Alert.alert('Falta el nombre');
    if (num(uses) <= 0) return Alert.alert('Rendimiento inválido', 'Indicá cuántos usos rinde el envase (mayor que 0).');
    const preservedCost = isReception ? (supply ? Number(supply.cost || 0) : 0) : num(cost);
    await saveSupply({ id: supply ? supply.id : undefined, name: name.trim(), cost: preservedCost, uses_total: num(uses), stock: num(stock), min_stock: num(minStock) });
    bump();
    onClose();
  };
  const remove = () =>
    Alert.alert('Eliminar insumo', 'También se quitará de las recetas de los servicios.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: async () => { if (supply) await deleteSupply(supply.id); bump(); onClose(); } },
    ]);

  return (
    <Sheet visible={visible} title={supply ? 'Editar insumo' : 'Nuevo insumo'} onClose={onClose} footer={<Btn title="Guardar" onPress={save} />}>
      <Field label="Nombre" value={name} onChangeText={setName} />
      {!isReception ? <Field label="Costo de compra ($)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" /> : null}
      <Field label="Rendimiento total (usos o unidades por envase)" value={uses} onChangeText={setUses} keyboardType="decimal-pad" />
      <Field label="Stock disponible (usos)" value={stock} onChangeText={setStock} keyboardType="decimal-pad" />
      <Field label="Stock mínimo para alerta (usos)" value={minStock} onChangeText={setMinStock} keyboardType="decimal-pad" />
      {!isReception && num(uses) > 0 ? <Text style={S.sub}>Costo por uso: {money(num(cost) / num(uses))}</Text> : null}
      {supply && !isReception ? <Btn kind="danger" title="Eliminar insumo" onPress={remove} style={{ marginTop: 24 }} /> : null}
    </Sheet>
  );
}

export default function Supplies() {
  const { tick, bump } = useContext(DataCtx);
  const { isReception, stockAlertsEnabled, openUpgrade } = usePlanFeatures();
  const [list, setList] = useState<Supply[]>([]);
  const [form, setForm] = useState<{ open: boolean; supply: Supply | null }>({ open: false, supply: null });

  useEffect(() => {
    let alive = true;
    listSupplies()
      .then((rows) => { if (alive) setList(Array.isArray(rows) ? rows : []); })
      .catch((err) => { console.warn('[supplies] listSupplies falló:', err instanceof Error ? err.message : String(err)); if (alive) setList([]); });
    return () => { alive = false; };
  }, [tick]);

  const safeList = Array.isArray(list) ? list : [];
  const totalValue = safeList.reduce((a, s) => a + (Number(s.stock) || 0) * unitCost(s), 0);
  const lowCount = safeList.filter((s) => stockAlertsEnabled && Number(s.uses_total) > 0 && (Number(s.min_stock) > 0 ? Number(s.stock) <= Number(s.min_stock) : Number(s.stock) / Math.max(1, Number(s.uses_total)) < 0.2)).length;

  return (
    <View style={S.screen}>
      <Header title="Insumos" right={<TouchableOpacity onPress={() => setForm({ open: true, supply: null })} accessibilityLabel="Nuevo insumo" accessibilityRole="button"><Plus size={26} strokeWidth={1.6} color={C.accent} /></TouchableOpacity>} />
      {!isReception ? (
        <View style={[S.card, { marginHorizontal: 20 }]}>
          <Text style={S.small}>Valor del stock disponible</Text>
          <Text style={S.big}>{money(totalValue)}</Text>
          {stockAlertsEnabled
            ? <Text style={[S.small, { marginTop: 4, color: lowCount > 0 ? C.danger : C.ok }]}>{lowCount > 0 ? `${lowCount} insumo(s) por debajo del stock mínimo` : 'Sin alertas de stock mínimo'}</Text>
            : <TouchableOpacity onPress={() => openUpgrade('stock_alerts')} style={{ marginTop: 8 }}><Text style={[S.small, { color: C.accent, fontWeight: '600' }]}>Activar alertas de stock mínimo (mejorar plan)</Text></TouchableOpacity>}
        </View>
      ) : (
        <View style={[S.card, { marginHorizontal: 20 }]}>
          <Text style={S.sub}>{list.length} insumos cargados · tocá un insumo para actualizar stock o reponer.</Text>
          {stockAlertsEnabled && lowCount > 0 ? <Text style={[S.small, { marginTop: 6, color: C.danger, fontWeight: '600' }]}>{lowCount} insumo(s) con stock bajo</Text> : null}
        </View>
      )}
      <FlatList
        data={safeList}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        renderItem={({ item }) => {
          const low = stockAlertsEnabled && item.uses_total > 0 && (item.min_stock > 0 ? item.stock <= item.min_stock : item.stock / item.uses_total < 0.2);
          return (
            <TouchableOpacity activeOpacity={0.75} style={S.card} onPress={() => setForm({ open: true, supply: item })}>
              <View style={[S.row, { justifyContent: 'space-between' }]}>
                <Text style={S.title}>{item.name}</Text>
                {!isReception ? <Text style={S.amount}>{money(item.stock * unitCost(item))}</Text> : null}
              </View>
              <Text style={S.sub}>{!isReception ? `Costo por uso ${money(unitCost(item))} · ` : ''}Rinde {fmtN(item.uses_total)}</Text>
              <View style={[S.row, { justifyContent: 'space-between', marginTop: 10 }]}>
                <View style={S.row}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: low ? C.danger : C.ok, marginRight: 8 }} />
                  <Text style={{ color: low ? C.danger : C.sub, fontSize: 13 }}>{fmtN(item.stock)} disponibles{low ? ' · stock bajo' : ''}</Text>
                </View>
                <TouchableOpacity
                  onPress={async () => { await restockSupply(item.id); bump(); }}
                  style={[S.row, { gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: low ? C.accent : C.border }]}
                >
                  <RefreshCw size={14} strokeWidth={1.6} color={C.accent} />
                  <Text style={{ color: C.text, fontSize: 13 }}>Reponer stock</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={<Text style={[S.sub, { textAlign: 'center', marginTop: 40 }]}>Sin insumos. Tocá + para agregar el primero.</Text>}
      />
      <SupplyForm key={form.open ? String(form.supply?.id ?? 'new') : 'closed'} supply={form.supply} visible={form.open} onClose={() => setForm({ open: false, supply: null })} />
    </View>
  );
}
