import React from 'react';
import { Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { cloudConfigured, supabase } from './cloud';
import { getDeviceId } from './device';

const REPORT_ENDPOINT = 'https://panel-five-ecru.vercel.app/api/app/diagnostic';

const TOPIC = 'aesthetic-studio-diag-9d6e2c7b4a1f';
const APP_VERSION = '1.3.0';
const FLUSH_MS = 15000;

type Kind = 'error' | 'crash' | 'log';
type DiagEvent = { kind: Kind; ts: string; message: string; stack?: string; url?: string };

let events: DiagEvent[] = [];
let lastFlush = 0;
let lastSig = '';
let lastSigAt = 0;
let flushing = false;
let initDone = false;
let hooksReady = false;
let pendingForce = false;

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
  return text.length > max ? `${text.slice(0, max - 1)}â€¦` : text;
}

function normalizeDiag(err: unknown, fallback = 'Error inesperado'): { message: string; stack: string; code: string } {
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const rawStack = err instanceof Error && err.stack ? err.stack : '';
  const message = safeText(rawMessage || fallback, 220);
  const stack = safeText(rawStack, 1800);
  const code = `ERR-${shortHash(`${message}|${stack || rawMessage || fallback}`)}`;
  return { message, stack, code };
}

function push(kind: Kind, message: string, stack?: string) {
  const msg = safeText(message, 1200);
  const sig = `${kind}:${msg}:${(stack || '').slice(0, 220)}`;
  const now = Date.now();
  if (sig === lastSig && now - lastSigAt < 30000) return;
  lastSig = sig;
  lastSigAt = now;
  events.push({ kind, ts: new Date().toISOString(), message: msg, stack: stack ? safeText(stack, 3000) : undefined, url: REPORT_ENDPOINT });
  if (events.length > 80) events = events.slice(-80);
}

function report(kind: Kind, err: unknown, fallback: string) {
  const d = normalizeDiag(err, fallback);
  push(kind, d.message, d.stack);
  return d;
}

export function initTelemetry() {
  if (initDone) return;
  initDone = true;
  installGlobalHooks();
  void flushDiagnostics(false);
}

async function getTelemetryPreference(): Promise<boolean> {
  if (!cloudConfigured) return true;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return true;
    const { data: profile } = await supabase.from('profiles').select('telemetry_enabled').eq('id', user.id).maybeSingle();
    return (profile as any)?.telemetry_enabled !== false;
  } catch (err) {
    console.warn('[telemetry] no se pudo leer la preferencia de telemetrÃ­a:', err instanceof Error ? err.message : String(err));
    return true;
  }
}

async function getRuntimeMeta() {
  let channel = 'unknown';
  let runtimeVersion = 'unknown';
  let updateId: string | null = null;
  try {
    const Updates = await import('expo-updates');
    channel = (Updates as any).channel || 'unknown';
    runtimeVersion = String((Updates as any).runtimeVersion || 'unknown');
    updateId = (Updates as any).updateId || null;
  } catch (err) {
    console.warn('[telemetry] no se pudo leer metadata de Updates:', err instanceof Error ? err.message : String(err));
  }
  return { channel, runtimeVersion, updateId };
}

async function mirrorCrash(kind: Kind, ev: DiagEvent) {
  if (!cloudConfigured || (kind !== 'error' && kind !== 'crash')) return;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    const runtime = await getRuntimeMeta();
    await supabase.from('crash_logs').insert({
      user_id: user.id,
      app_version: APP_VERSION,
      platform: Platform.OS,
      channel: runtime.channel,
      runtime_version: runtime.runtimeVersion,
      update_id: runtime.updateId,
      message: safeText(ev.message, 2000),
      stack: safeText(ev.stack || '', 8000),
    });
  } catch (err) {
    console.warn('[telemetry] mirror en crash_logs fallÃ³:', err instanceof Error ? err.message : String(err));
  }
}

async function mirrorAppCommandCrash(kind: Kind, ev: DiagEvent) {
  if (kind !== 'error' && kind !== 'crash') return;
  try {
    const { logAppCommandCrash } = await import('./appCommand');
    await logAppCommandCrash(ev.message, ev.stack || '', kind === 'crash' ? 'fatal' : 'error');
  } catch (err) {
    console.warn('[telemetry] espejo AppCommand fallÃ³:', err instanceof Error ? err.message : String(err));
  }
}

async function postNtfy(ev: DiagEvent) {
  try {
    const deviceId = await getDeviceId();
    const runtime = await getRuntimeMeta();
    const body = JSON.stringify({
      kind: ev.kind,
      ts: ev.ts,
      deviceId,
      appVersion: APP_VERSION,
      platform: Platform.OS,
      channel: runtime.channel,
      runtimeVersion: runtime.runtimeVersion,
      updateId: runtime.updateId,
      message: safeText(ev.message, 2000),
      stack: safeText(ev.stack || '', 8000),
    });
    await fetch(`https://ntfy.sh/${TOPIC}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Title: `AS ${ev.kind}` },
      body,
    });
  } catch (err) {
    console.warn('[telemetry] envÃ­o ntfy fallÃ³:', err instanceof Error ? err.message : String(err));
  }
}

export async function flushDiagnostics(force = false) {
  const now = Date.now();
  if (flushing) {
    if (force) pendingForce = true;
    return;
  }
  if (!force && now - lastFlush < FLUSH_MS) return;
  if (!events.length) {
    lastFlush = now;
    return;
  }
  flushing = true;
  pendingForce = false;
  const batch = events.splice(0, events.length);
  lastFlush = now;
  try {
    const enabled = await getTelemetryPreference();
    if (!enabled) return;
    const first = batch.find((e) => e.kind === 'error' || e.kind === 'crash') || batch[0];
    const tail = batch.slice(-8).map((e) => ({ kind: e.kind, ts: e.ts, message: e.message, stack: e.stack }));
    const payload = {
      summary: `[${first.kind}] ${first.message.slice(0, 180)}`,
      detail: `eventos=${batch.length}\nprimero=${first.ts}\nultimo=${batch[batch.length - 1]?.ts || ''}\n\n${JSON.stringify(tail, null, 2)}`,
      severity: batch.some((e) => e.kind === 'crash') ? 'crash' : 'error',
      diagnostics: { source: 'auto-telemetry', count: batch.length, events: tail },
      userEmail: null,
      source: 'auto_telemetry',
    };
    try {
      await fetch(REPORT_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    } catch (err) {
      console.warn('[telemetry] envío panel falló:', err instanceof Error ? err.message : String(err));
    }
    for (const ev of batch) {
      await postNtfy(ev);
      await mirrorCrash(ev.kind, ev);
      await mirrorAppCommandCrash(ev.kind, ev);
    }
  } catch (err) {
    events = [...batch, ...events].slice(-80);
    console.warn('[telemetry] flushDiagnostics fallÃ³:', err instanceof Error ? err.message : String(err));
  } finally {
    flushing = false;
    if (pendingForce || (events.length > 0 && Date.now() - lastFlush >= FLUSH_MS)) {
      const forceNext = pendingForce;
      pendingForce = false;
      void flushDiagnostics(forceNext);
    }
  }
}

function installGlobalHooks() {
  if (hooksReady) return;
  hooksReady = true;
  const g: any = globalThis as any;

  const prevHandler = (globalThis as any).ErrorUtils?.getGlobalHandler?.();
  if ((globalThis as any).ErrorUtils?.setGlobalHandler) {
    (globalThis as any).ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      report(isFatal ? 'crash' : 'error', error, isFatal ? 'Error fatal de la app' : 'Error de la app');
      void flushDiagnostics(true);
      try {
        if (typeof prevHandler === 'function') prevHandler(error, isFatal);
      } catch (inner) {
        console.warn('[telemetry] handler previo de ErrorUtils fallÃ³:', inner instanceof Error ? inner.message : String(inner));
      }
    });
  }

  const prevRejection = g.onunhandledrejection;
  g.onunhandledrejection = (ev: any) => {
    const reason = ev?.reason ?? ev;
    report('error', reason, 'Promesa rechazada sin capturar');
    void flushDiagnostics(true);
    try {
      if (typeof prevRejection === 'function') prevRejection(ev);
    } catch (inner) {
      console.warn('[telemetry] handler previo de unhandledrejection fallÃ³:', inner instanceof Error ? inner.message : String(inner));
    }
  };

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: any[]) => {
    try {
      const message = args.map((a) => {
        if (a instanceof Error) return `${a.message}${a.stack ? `\n${a.stack}` : ''}`;
        if (typeof a === 'string') return a;
        try { return JSON.stringify(a); } catch { return String(a); }
      }).join(' | ');
      push('error', message);
      void flushDiagnostics(false);
    } catch {}
    originalConsoleError(...args);
  };
}

type BoundaryProps = { children: React.ReactNode; onReset?: () => void; resetKey?: string | number };
type BoundaryState = { failed: boolean; code: string; message: string };

export class TelemetryBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false, code: '', message: '' };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    const d = normalizeDiag(error, 'La app encontrÃ³ un error inesperado');
    return { failed: true, code: d.code, message: d.message };
  }

  componentDidCatch(error: unknown) {
    report('crash', error, 'La app encontrÃ³ un error inesperado');
    void flushDiagnostics(true);
  }

  private handleRetry = () => {
    this.setState({ failed: false, code: '', message: '' }, () => {
      try {
        this.props.onReset?.();
      } catch (err) {
        console.warn('[telemetry] onReset del ErrorBoundary fallÃ³:', err instanceof Error ? err.message : String(err));
      }
    });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#181416' }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'center' }}>
          <View style={{ backgroundColor: '#221D20', borderWidth: 1, borderColor: '#3D363A', borderRadius: 16, padding: 20, gap: 12 }}>
            <Text style={{ color: '#F3EBE3', fontSize: 22, fontWeight: '700' }}>OcurriÃ³ un error inesperado</Text>
            <Text style={{ color: '#CFC1B6', fontSize: 14, lineHeight: 20 }}>
              La app detectÃ³ un problema al mostrar esta pantalla. PodÃ©s reintentar sin cerrar la app.
            </Text>
            <View style={{ backgroundColor: '#181416', borderWidth: 1, borderColor: '#3D363A', borderRadius: 12, padding: 12, gap: 6 }}>
              <Text style={{ color: '#D89AAC', fontSize: 12, fontWeight: '700' }}>CÃ³digo: {this.state.code || 'ERR-00000000'}</Text>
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
              Si vuelve a pasar, compartÃ­ el cÃ³digo de error para poder corregirlo rÃ¡pido.
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }
}



