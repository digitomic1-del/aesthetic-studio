export function normalizePhone(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}

export function isValidPhone(value: string | null | undefined) {
  const digits = normalizePhone(value);
  return digits.length >= 8 && digits.length <= 15;
}

export function isValidBookingCode(value: string | null | undefined) {
  const code = String(value || "").trim();
  return /^[A-Za-z0-9-]{6,8}$/.test(code);
}

export function isValidFutureDate(value: string | Date | null | undefined, now = Date.now()) {
  if (!value) return false;
  const d = value instanceof Date ? value : new Date(value);
  return !Number.isNaN(d.getTime()) && d.getTime() > now + 60_000;
}

export function toFutureIso(value: string | Date | null | undefined, now = Date.now()) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime()) || d.getTime() <= now + 60_000) return null;
  return d.toISOString();
}

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isUniqueViolation(error: unknown) {
  const err = error as any;
  const code = String(err?.code || err?.error?.code || "");
  const message = String(err?.message || err?.details || "");
  return code === "23505" || /duplicate key value|unique constraint|23505/i.test(message);
}

export const DOUBLE_BOOKING_MESSAGE = "Ese horario acaba de ser reservado por otra persona, elegí otro disponible";
