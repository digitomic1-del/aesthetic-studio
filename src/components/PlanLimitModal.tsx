import React from 'react';
import { View, Text, Modal } from 'react-native';
import { S } from '../ui';
import { Sparkles } from 'lucide-react-native';

export const PLAN_LIMIT_TITLES: Record<string, string> = {
  staff: 'Límite de profesionales alcanzado',
  branches: 'Límite de sucursales alcanzado',
  services: 'Límite de servicios alcanzado',
  monthly_jobs: 'Límite de turnos mensuales alcanzado',
  advanced_reports: 'Reportes avanzados exclusivos',
  online_booking: 'Turnos online no incluidos en tu plan',
  staff_roles: 'Modo Recepción y roles de equipo',
  technical_sheets: 'Ficha técnica y evolución',
  digital_consents: 'Consentimientos digitales',
  gift_cards: 'Gift Cards y tarjetas regalo',
  session_packages: 'Paquetes de sesiones prepago',
  stock_alerts: 'Alertas de stock mínimo',
  ai_assistant: 'Asistente IA para tu estudio',
  referrals: 'Programa de referidos',
};

export function getPlanLimitDesc(resource: string, limit: number): string {
  const descs: Record<string, string> = {
    staff: `Tu plan actual permite hasta ${limit} profesional(es). Subí de plan para sumar más equipo y comisiones.`,
    branches: `Tu plan actual permite hasta ${limit} sucursal(es). Subí de plan para gestionar múltiples locales.`,
    services: `Tu plan actual permite hasta ${limit} servicios en catálogo. Subí de plan para ampliar tu oferta.`,
    monthly_jobs: 'Alcanzaste el tope de turnos mensuales de tu plan. Subí de plan para operar sin límites.',
    advanced_reports: 'Los reportes financieros avanzados, rentabilidad neta y métricas detalladas están disponibles en planes superiores.',
    online_booking: 'Tu plan actual no incluye agenda online pública. Mejorá tu plan para recibir reservas automáticas desde tu enlace.',
    staff_roles: 'El Modo Recepción con PIN del Dueño y roles de equipo está disponible en planes con gestión de staff.',
    technical_sheets: 'La ficha técnica permanente y el historial de evolución antes/después requieren un plan que incluya este módulo.',
    digital_consents: 'Los consentimientos informados digitales firmados por tus clientas están incluidos en planes superiores.',
    gift_cards: 'Vendé y canjeá Gift Cards en tu estudio mejorando tu plan.',
    session_packages: 'La venta y control de paquetes de sesiones prepago está disponible en planes superiores.',
    stock_alerts: 'Las alertas automáticas de stock bajo y mínimo se activan mejorando tu plan.',
    ai_assistant: 'El Asistente IA no está incluido en tu plan actual. Podés habilitarlo mejorando tu plan.',
    referrals: 'El programa de referidos con recompensas está disponible en planes que incluyen este módulo.',
  };
  return descs[resource] || 'Esta función no está incluida en tu plan actual. Subí de plan para desbloquearla.';
}

export function PlanLimitModal({ visible, resource, limit, onUpgrade, onClose }: { visible: boolean; resource: string; limit: number; onUpgrade: () => void; onClose: () => void }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 24 }}>
        <View style={[S.card, { backgroundColor: '#111827', borderColor: '#374151', borderWidth: 1 }]}>
          <View style={[S.row, { gap: 10, marginBottom: 12 }]}>
            <Sparkles size={24} color="#60a5fa" />
            <Text style={[S.title, { fontSize: 18, color: '#fff', flex: 1 }]}>{PLAN_LIMIT_TITLES[resource] || 'Límite del plan'}</Text>
          </View>
          <Text style={[S.sub, { color: '#9ca3af', marginBottom: 20, lineHeight: 20 }]}>{getPlanLimitDesc(resource, limit)}</Text>
          <View style={{ gap: 10 }}>
            <View style={{ backgroundColor: '#1d4ed8', borderRadius: 12, overflow: 'hidden' }}>
              <Text onPress={onUpgrade} style={{ color: '#fff', textAlign: 'center', paddingVertical: 14, fontWeight: '700' }}>Subir de plan</Text>
            </View>
            <Text onPress={onClose} style={{ color: '#9ca3af', textAlign: 'center', paddingVertical: 10, fontWeight: '600' }}>Ahora no</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}
