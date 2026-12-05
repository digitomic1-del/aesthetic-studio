export const money = (n: number): string => {
  const v = Math.round(n);
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-$ ' : '$ ') + s;
};
const p = (n: number) => (n < 10 ? '0' + n : String(n));
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fmtDT = (iso: string) => `${fmtDate(iso)}  ${fmtTime(iso)}`;
export const num = (s: string): number => {
  const n = parseFloat(String(s).replace(',', '.'));
  return isFinite(n) ? n : 0;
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
  const a = day(from);
  const b = day(to);
  return [a, new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1)];
}

export interface BJob { date: string; price: number; cost: number }
export interface BJobQ extends BJob { quota: number }

const monthKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}`;
};

/** Reparte la cuota de inversión trabajo por trabajo, en orden cronológico. */
export function allocateQuota(jobs: BJob[], mode: 'priority' | 'percent', target: number, pct: number): BJobQ[] {
  const sorted = [...jobs].sort((a, b) => (a.date < b.date ? -1 : 1));
  const remaining: Record<string, number> = {};
  return sorted.map((j) => {
    const free = Math.max(j.price - j.cost, 0);
    let quota = 0;
    if (mode === 'priority') {
      const k = monthKey(j.date);
      const rem = remaining[k] === undefined ? target : remaining[k];
      quota = Math.min(free, rem);
      remaining[k] = rem - quota;
    } else {
      quota = (free * pct) / 100;
    }
    return { ...j, quota };
  });
}

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
