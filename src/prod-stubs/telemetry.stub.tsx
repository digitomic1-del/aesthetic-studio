import React from 'react';

export type DiagKind = 'error' | 'crash' | 'suggestion' | 'test' | 'log';

export type TelemetrySignal = {
  topic: string;
  url: string;
  at: string;
  ok: boolean | null;
  kind: DiagKind | '';
  message: string;
  payload: string;
};

export const TELEMETRY_TOPIC = '';

export function getTelemetrySignal(): TelemetrySignal | null {
  return null;
}

export async function loadTelemetryPref(): Promise<boolean> {
  return false;
}

export function telemetryEnabled(): boolean {
  return false;
}

export async function setTelemetryEnabled(_value: boolean) {}

export async function reportEvent(_kind: DiagKind, _message: string, _stack?: string) {}

export async function flushDiagnostics() {}

export function initTelemetry() {}

export class TelemetryBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {}

  render() {
    return this.props.children;
  }
}
