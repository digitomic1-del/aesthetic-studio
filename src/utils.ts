export const safeNumber = (n: unknown, fallback = 0): number => {
  if (typeof n === 'number') return Number.isFinite(n) ? n : fallback;
  if (n === null || n === undefined || n === '') return fallback;
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
};

export const safeDate = (value: Date | string | number | null | undefined, fallback?: Date): Date => {
  const base = fallback && Number.isFinite(fallback.getTime()) ? new Date(fallback.getTime()) : new Date();
  if (value === null || value === undefined || value === '') return base;
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isFinite(d.getTime()) ? d : base;
};

export const safeIso = (value: Date | string | number | null | undefined): string => safeDate(value).toISOString();

export const money = (n: number): string => {
  const v = Math.round(safeNumber(n, 0));
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-$ ' : '$ ') + s;
};
const p = (n: number) => (n < 10 ? '0' + n : String(n));
export const fmtDate = (iso?: string | null) => {
  const d = new Date(String(iso || ''));
  if (!Number.isFinite(d.getTime())) return 'â€”';
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const fmtTime = (iso?: string | null) => {
  const d = new Date(String(iso || ''));
  if (!Number.isFinite(d.getTime())) return '--:--';
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fmtDT = (iso?: string | null) => {
  const d = new Date(String(iso || ''));
  if (!Number.isFinite(d.getTime())) return 'â€”';
  return `${fmtDate(iso)}  ${fmtTime(iso)}`;
};
export const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'] as const;

export const num = (s: string | number | null | undefined): number => {
  const n = parseFloat(String(s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export type Period = 'today' | 'week' | 'month' | 'custom';

export function periodRange(period: Period, from: Date, to: Date): [Date, Date] {
  const now = new Date();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (period === 'today') {
    const s = day(now);
    return [s, new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1)];
  }
  if (period === 'week') {
    const s = day(now);
    const back = (s.getDay() + 6) % 7; // lunes = inicio
    const start = new Date(s.getFullYear(), s.getMonth(), s.getDate() - back);
    return [start, new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7)];
  }
  if (period === 'month') {
    return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1)];
  }
  const a = day(safeDate(from));
  const b = day(safeDate(to));
  const bEnd = new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1);
  if (bEnd.getTime() <= a.getTime()) return [a, new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1)];
  return [a, bEnd];
}

export interface BJob { date: string; price: number; cost: number }
export interface BJobQ extends BJob { quota: number }

const monthKey = (iso: string): string | null => {
  const d = new Date(String(iso || ''));
  return Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${d.getMonth()}` : null;
};

/** Reparte la cuota de inversiÃ³n trabajo por trabajo, en orden cronolÃ³gico. */
export function allocateQuota(jobs: BJob[], mode: 'priority' | 'percent', target: number, pct: number): BJobQ[] {
  const list = Array.isArray(jobs) ? jobs.filter(Boolean) : [];
  const safeTarget = Math.max(0, safeNumber(target, 0));
  const safePct = Math.min(100, Math.max(0, safeNumber(pct, 0)));
  const sorted = [...list].sort((a, b) => {
    const da = String(a?.date || '');
    const db = String(b?.date || '');
    return da < db ? -1 : da > db ? 1 : 0;
  });
  const remaining: Record<string, number> = {};
  return sorted.map((j) => {
    const free = Math.max(safeNumber(j?.price, 0) - safeNumber(j?.cost, 0), 0);
    let quota = 0;
    if (mode === 'priority') {
      const k = monthKey(j?.date);
      if (k) {
        const rem = remaining[k] === undefined ? safeTarget : remaining[k];
        quota = Math.min(free, Math.max(rem, 0));
        remaining[k] = rem - quota;
      }
    } else {
      quota = (free * safePct) / 100;
    }
    return { ...j, quota: Number.isFinite(quota) ? quota : 0 };
  });
}

