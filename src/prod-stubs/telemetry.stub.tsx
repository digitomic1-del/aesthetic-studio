import React from 'react';
import { Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';

const TOPIC = 'aesthetic-studio-diag-9d6e2c7b4a1f';
const APP_VERSION = '1.3.0';

type BoundaryProps = { children: React.ReactNode; onReset?: () => void; resetKey?: string | number };
type BoundaryState = { failed: boolean; code: string; message: string };

let initDone = false;
let hooksReady = false;

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 8);
}

function safeText(value: unknown, max = 320): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return 'Error inesperado';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function normalizeDiag(err: unknown, fallback = 'Error inesperado'): { message: string; stack: string; code: string } {
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const rawStack = err instanceof Error && err.stack ? err.stack : '';
  const message = safeText(rawMessage || fallback, 220);
  const stack = safeText(rawStack, 1800);
  const code = `ERR-${shortHash(`${message}|${stack || rawMessage || fallback}`)}`;
  return { message, stack, code };
}

async function reportNtfy(kind: 'error' | 'crash', err: unknown) {
  try {
    const d = normalizeDiag(err, kind === 'crash' ? 'Crash de la app' : 'Error de la app');
    const body = JSON.stringify({
      kind,
      ts: new Date().toISOString(),
      appVersion: APP_VERSION,
      platform: Platform.OS,
      channel: 'production',
      runtimeVersion: 'unknown',
      message: d.message,
      stack: d.stack,
      code: d.code,
    });
    await fetch(`https://ntfy.sh/${TOPIC}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Title: `AS ${kind}` },
      body,
    });
  } catch (e) {
    console.warn('[telemetry-stub] envío de diagnóstico falló:', e instanceof Error ? e.message : String(e));
  }
}

export function initTelemetry() {
  if (initDone) return;
  initDone = true;
  if (hooksReady) return;
  hooksReady = true;
  const g: any = globalThis as any;
  try {
    const prevHandler = (globalThis as any).ErrorUtils?.getGlobalHandler?.();
    if ((globalThis as any).ErrorUtils?.setGlobalHandler) {
      (globalThis as any).ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
        void reportNtfy(isFatal ? 'crash' : 'error', error);
        try { if (typeof prevHandler === 'function') prevHandler(error, isFatal); } catch (inner) {
          console.warn('[telemetry-stub] handler previo ErrorUtils falló:', inner instanceof Error ? inner.message : String(inner));
        }
      });
    }
    const prevRejection = g.onunhandledrejection;
    g.onunhandledrejection = (ev: any) => {
      void reportNtfy('error', ev?.reason ?? ev);
      try { if (typeof prevRejection === 'function') prevRejection(ev); } catch (inner) {
        console.warn('[telemetry-stub] handler previo rejection falló:', inner instanceof Error ? inner.message : String(inner));
      }
    };
  } catch (err) {
    console.warn('[telemetry-stub] no se pudieron instalar hooks globales:', err instanceof Error ? err.message : String(err));
  }
}

export async function flushDiagnostics(_force = false) {
  return;
}

export class TelemetryBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false, code: '', message: '' };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    const d = normalizeDiag(error, 'La app encontró un error inesperado');
    return { failed: true, code: d.code, message: d.message };
  }

  componentDidCatch(error: unknown) {
    void reportNtfy('crash', error);
  }

  private handleRetry = () => {
    this.setState({ failed: false, code: '', message: '' }, () => {
      try { this.props.onReset?.(); } catch (err) {
        console.warn('[telemetry-stub] onReset del ErrorBoundary falló:', err instanceof Error ? err.message : String(err));
      }
    });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#181416' }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'center' }}>
          <View style={{ backgroundColor: '#221D20', borderWidth: 1, borderColor: '#3D363A', borderRadius: 16, padding: 20, gap: 12 }}>
            <Text style={{ color: '#F3EBE3', fontSize: 22, fontWeight: '700' }}>Ocurrió un error inesperado</Text>
            <Text style={{ color: '#CFC1B6', fontSize: 14, lineHeight: 20 }}>
              La app detectó un problema al mostrar esta pantalla. Podés reintentar sin cerrar la app.
            </Text>
            <View style={{ backgroundColor: '#181416', borderWidth: 1, borderColor: '#3D363A', borderRadius: 12, padding: 12, gap: 6 }}>
              <Text style={{ color: '#D89AAC', fontSize: 12, fontWeight: '700' }}>Código: {this.state.code || 'ERR-00000000'}</Text>
              <Text style={{ color: '#F3EBE3', fontSize: 13, lineHeight: 18 }}>{this.state.message || 'Error inesperado'}</Text>
            </View>
            <TouchableOpacity
              onPress={this.handleRetry}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Reintentar y volver a Agenda"
              style={{ backgroundColor: '#D89AAC', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', marginTop: 4 }}
            >
              <Text style={{ color: '#181416', fontSize: 15, fontWeight: '700' }}>Reintentar / Volver a Agenda</Text>
            </TouchableOpacity>
            <Text style={{ color: '#CFC1B6', fontSize: 12, lineHeight: 17 }}>
              Si vuelve a pasar, compartí el código de error para poder corregirlo rápido.
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }
}
