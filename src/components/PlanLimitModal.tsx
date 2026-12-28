import React from 'react';
import { View, Text } from 'react-native';
import { S } from '../ui';
import { Sparkles } from 'lucide-react-native';

export function PlanLimitModal({ visible, resource, limit, onUpgrade, onClose }: { visible: boolean; resource: string; limit: number; onUpgrade: () => void; onClose: () => void }) {
  if (!visible) return null;
  const titles: Record<string, string> = {
    staff: 'Límite de profesionales alcanzado',
    branches: 'Límite de sucursales alcanzado',
    services: 'Límite de servicios alcanzado',
    monthly_jobs: 'Límite de turnos mensuales alcanzado',
    advanced_reports: 'Reportes avanzados exclusivos',
  };
  const desc: Record<string, string> = {
    staff: `Tu plan actual permite hasta ${limit} profesional(es). Subí de plan para sumar más equipo y comisiones.`,
    branches: `Tu plan actual permite hasta ${limit} sucursal(es). Subí de plan para gestionar múltiples locales.`,
    services: `Tu plan actual permite hasta ${limit} servicios en catálogo. Subí de plan para ampliar tu oferta.`,
    monthly_jobs: `Alcanzaste el tope de turnos mensuales de tu plan. Subí de plan para operar sin límites.`,
    advanced_reports: 'Los reportes financieros avanzados y métricas detalladas están disponibles en planes superiores.',
  };

  return (
    <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 999, justifyContent: 'center', padding: 24 }}>
      <View style={[S.card, { backgroundColor: '#111827', borderColor: '#374151', borderWidth: 1 }]}>
        <View style={[S.row, { gap: 10, marginBottom: 12 }]}>
          <Sparkles size={24} color="#60a5fa" />
          <Text style={[S.title, { fontSize: 18, color: '#fff', flex: 1 }]}>{titles[resource] || 'Límite del plan'}</Text>
        </View>
        <Text style={[S.sub, { color: '#9ca3af', marginBottom: 20, lineHeight: 20 }]}>{desc[resource] || 'Necesitás subir de plan para continuar.'}</Text>
        <View style={{ gap: 10 }}>
          <View style={{ backgroundColor: '#1d4ed8', borderRadius: 12, overflow: 'hidden' }}>
            <Text onPress={onUpgrade} style={{ color: '#fff', textAlign: 'center', paddingVertical: 14, fontWeight: '700' }}>Subir de plan</Text>
          </View>
          <Text onPress={onClose} style={{ color: '#9ca3af', textAlign: 'center', paddingVertical: 10, fontWeight: '600' }}>Ahora no</Text>
        </View>
      </View>
    </View>
  );
}
