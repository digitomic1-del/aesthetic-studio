import React from 'react';
import { Platform, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';

/**
 * Vínculo gratuito dispositivo -> panel (sin cuentas ni servidores propios).
 * Las apps instaladas publican diagnósticos en un canal de ntfy.sh y PanelApps los
 * lee, los pasa al asistente IA y publica la corrección por OTA (EAS Update).
 * El identificador debe coincidir con TELEMETRY_TOPIC en panel/app.py.
 */
export const TELEMETRY_TOPIC = 'aesthetic-studio-diag-9d6e2c7b4a1f';
const NTFY = 'https://ntfy.sh';
const QUEUE_KEY = 'diag_queue_v1';
const ENABLED_KEY = 'diag_enabled_v1';
const MAX_QUEUE = 40;

export type DiagKind = 'error' | 'crash' | 'suggestion' | 'test' | 'log';

interface DiagEvent {
  id: string;
  ts: string;
  kind: DiagKind;
  appVersion: string;
  channel: string;
  platform: string;
  message: string;
  stack?: string;
}

let enabled = true;
let flushing = false;
let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

export type TelemetrySignal = {
  topic: string;
  url: string;
  at: string;
  ok: boolean | null;
  kind: DiagKind | '';
  message: string;
  payload: string;
};

let lastSignal: TelemetrySignal | null = null;

export function getTelemetrySignal(): TelemetrySignal | null {
  return lastSignal;
}

function meta() {
  return {
    appVersion: String(Updates.runtimeVersion ?? '—'),
    channel: String(Updates.channel ?? '—'),
    platform: Platform.OS,
  };
}

function sanitize(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
}

async function readQueue(): Promise<DiagEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data) ? (data as DiagEvent[]) : [];
  } catch {
    return [];
  }
}

async function writeQueue(items: DiagEvent[]) {
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-MAX_QUEUE)));
  } catch {}
}

// Serializa el acceso a la cola: evita que dos escrituras simultáneas se pisen
// (leer-modificar-escribir) y que un envío en curso borre eventos recién encolados.
let queueLock: Promise<unknown> = Promise.resolve();

function withQueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueLock.then(fn, fn);
  queueLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function purgeTelemetryQueue(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  await withQueue(async () => { await writeQueue([]); });
}

export async function loadTelemetryPref(): Promise<boolean> {
  try {
    const v = await AsyncStorage.getItem(ENABLED_KEY);
    enabled = v !== '0';
  } catch {}
  return enabled;
}

export function telemetryEnabled(): boolean {
  return enabled;
}

export async function setTelemetryEnabled(value: boolean) {
  enabled = value;
  try {
    await AsyncStorage.setItem(ENABLED_KEY, value ? '1' : '0');
  } catch {}
  if (value) void flushDiagnostics();
}

/** Encola un evento; se envía en segundo plano sin bloquear la app. */
export async function reportEvent(kind: DiagKind, message: string, stack?: string) {
  if (!enabled) return;
  const ev: DiagEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: new Date().toISOString(),
    kind,
    ...meta(),
    message: sanitize(message) || '(sin mensaje)',
  };
  if (stack) ev.stack = sanitize(stack).slice(0, 3000);
  try {
    await withQueue(async () => {
      const q = await readQueue();
      q.push(ev);
      await writeQueue(q);
    });
  } catch {}
  // espejo a AppCommand Center (Supabase) cuando este configurado
  try {
    const { logAppCommandCrash } = await import('./appCommand');
    if (kind === 'error' || kind === 'crash') void logAppCommandCrash(ev.message, ev.stack || '', kind === 'crash' ? 'fatal' : 'error');
  } catch {}
  scheduleFlush(1500);
}

function scheduleFlush(ms: number) {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushDiagnostics();
  }, ms);
}

async function sendEvent(ev: DiagEvent): Promise<boolean> {
  const url = `${NTFY}/${TELEMETRY_TOPIC}`;
  const payload = JSON.stringify(ev);
  lastSignal = {
    topic: TELEMETRY_TOPIC,
    url,
    at: new Date().toISOString(),
    ok: null,
    kind: ev.kind,
    message: ev.message,
    payload,
  };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        Title: 'Aesthetic Studio',
        Priority: ev.kind === 'error' || ev.kind === 'crash' ? 'high' : 'default',
        Tags: ev.kind,
      },
      body: payload,
    });
    lastSignal = { ...lastSignal, ok: res.ok, at: new Date().toISOString() };
    return res.ok;
  } catch {
    lastSignal = { ...lastSignal, ok: false, at: new Date().toISOString() };
    return false;
  }
}

/** Envía la cola al canal. Si falla la red conserva los eventos para reintentar. */
export async function flushDiagnostics() {
  if (!enabled) return;
  if (flushing) {
    // Ya hay un envío en curso: reintentar luego en vez de perder el pendiente.
    scheduleFlush(5000);
    return;
  }
  flushing = true;
  try {
    const batch = await withQueue(() => readQueue());
    if (batch.length) {
      const sent = new Set<string>();
      for (const ev of batch) {
        if (await sendEvent(ev)) sent.add(ev.id);
      }
      if (sent.size) {
        // Borrar solo lo enviado, preservando eventos encolados durante el envío.
        await withQueue(async () => {
          const current = await readQueue();
          await writeQueue(current.filter((e) => !sent.has(e.id)));
        });
      }
    }
  } catch {
  } finally {
    // Siempre liberar el candado (incluso si la cola estaba vacía) para no
    // bloquear para siempre el envío de diagnósticos futuros.
    flushing = false;
  }
  const pending = await withQueue(() => readQueue()).catch(() => [] as DiagEvent[]);
  if (pending.length) scheduleFlush(30000);
}

/** Engancha el manejador global de errores y vacía la cola pendiente. */
export function initTelemetry() {
  if (started) return;
  started = true;
  void loadTelemetryPref().then(() => flushDiagnostics());
  const g: any = globalThis as any;
  const prev = g.ErrorUtils?.getGlobalHandler?.();
  if (g.ErrorUtils?.setGlobalHandler) {
    g.ErrorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
      void reportEvent(isFatal ? 'crash' : 'error', error?.message || error, error?.stack);
      if (prev) prev(error, isFatal);
    });
  }
  if (typeof g.addEventListener === 'function') {
    try {
      g.addEventListener('unhandledrejection', (e: any) => {
        const r = e?.reason;
        void reportEvent('error', r?.message || r, r?.stack);
      });
    } catch {}
  }
}

/** Envuelve la app: ante un crash de render lo reporta y evita la pantalla en blanco. */
export class TelemetryBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    void reportEvent('crash', error.message, error.stack);
  }

  render() {
    if (this.state.failed) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', marginBottom: 8 }}>Algo salió mal</Text>
          <Text style={{ textAlign: 'center', opacity: 0.7 }}>El error se envió al panel para su corrección. Reabrí la app.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}
