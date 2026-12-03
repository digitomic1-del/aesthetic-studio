import React, { useContext, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert } from 'react-native';
import { Plus, RefreshCw } from 'lucide-react-native';
import { C } from '../theme';
import { money, num } from '../utils';
import { Supply, listSupplies, saveSupply, deleteSupply, restockSupply } from '../db';
import { S, DataCtx, Header, Btn, Field, Sheet } from '../ui';

const unitCost = (s: Supply) => (s.uses_total > 0 ? s.cost / s.uses_total : 0);
const fmtN = (n: number) => String(Math.round(n * 100) / 100);

function SupplyForm({ supply, visible, onClose }: { supply: Supply | null; visible: boolean; onClose: () => void }) {
  const { bump } = useContext(DataCtx);
  const [name, setName] = useState('');
  const [cost, setCost] = useState('');
  const [uses, setUses] = useState('');
  const [stock, setStock] = useState('');
  useEffect(() => {
    if (!visible) return;
    setName(supply ? supply.name : '');
    setCost(supply ? String(supply.cost) : '');
    setUses(supply ? String(supply.uses_total) : '');
    setStock(supply ? String(supply.stock) : '');
  }, [visible, supply]);

  const save = async () => {
    if (!name.trim()) return Alert.alert('Falta el nombre');
    if (num(uses) <= 0) return Alert.alert('Rendimiento inválido', 'Indicá cuántos usos rinde el envase (mayor que 0).');
    await saveSupply({ id: supply ? supply.id : undefined, name: name.trim(), cost: num(cost), uses_total: num(uses), stock: num(stock) });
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
      <Field label="Costo de compra ($)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" />
      <Field label="Rendimiento total (usos o unidades por envase)" value={uses} onChangeText={setUses} keyboardType="decimal-pad" />
      <Field label="Stock disponible (usos)" value={stock} onChangeText={setStock} keyboardType="decimal-pad" />
      {num(uses) > 0 ? <Text style={S.sub}>Costo por uso: {money(num(cost) / num(uses))}</Text> : null}
      {supply ? <Btn kind="danger" title="Eliminar insumo" onPress={remove} style={{ marginTop: 24 }} /> : null}
    </Sheet>
  );
}

export default function Supplies() {
  const { tick, bump } = useContext(DataCtx);
  const [list, setList] = useState<Supply[]>([]);
  const [form, setForm] = useState<{ open: boolean; supply: Supply | null }>({ open: false, supply: null });

  useEffect(() => {
    listSupplies().then(setList);
  }, [tick]);

  const totalValue = list.reduce((a, s) => a + s.stock * unitCost(s), 0);

  return (
    <View style={S.screen}>
      <Header title="Insumos" right={<TouchableOpacity onPress={() => setForm({ open: true, supply: null })}><Plus size={26} strokeWidth={1.6} color={C.accent} /></TouchableOpacity>} />
      <View style={[S.card, { marginHorizontal: 20 }]}>
        <Text style={S.small}>Valor del stock disponible</Text>
        <Text style={S.big}>{money(totalValue)}</Text>
      </View>
      <FlatList
        data={list}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        renderItem={({ item }) => {
          const low = item.uses_total > 0 && item.stock / item.uses_total < 0.2;
          return (
            <TouchableOpacity activeOpacity={0.75} style={S.card} onPress={() => setForm({ open: true, supply: item })}>
              <View style={[S.row, { justifyContent: 'space-between' }]}>
                <Text style={S.title}>{item.name}</Text>
                <Text style={S.amount}>{money(item.stock * unitCost(item))}</Text>
              </View>
              <Text style={S.sub}>Costo por uso {money(unitCost(item))} · Rinde {fmtN(item.uses_total)}</Text>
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
      <SupplyForm supply={form.supply} visible={form.open} onClose={() => setForm({ open: false, supply: null })} />
    </View>
  );
}
