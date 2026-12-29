import "server-only";

const REDACTED_TOKEN = "[TOKEN_REDACTED]";
const REDACTED_KEY = "[KEY_REDACTED]";
const REDACTED_MP_KEY = "[MP_KEY_REDACTED]";
const REDACTED_CARD = "[CARD_REDACTED]";
const REDACTED_CVV = "[CVV_REDACTED]";
const REDACTED_BANK = "[BANK_ACCOUNT_REDACTED]";
const REDACTED_EMAIL = "[EMAIL_REDACTED]";
const REDACTED_PHONE = "[PHONE_REDACTED]";
const REDACTED_DOC = "[DOC_REDACTED]";

const SENSITIVE_KEY =
  /(^|_)(cvv|cvc|security_code|card_number|cardno|cardnum|card_token|card_expir|card_exp|credit_card|debit_card|cardholder|access_token|refresh_token|mp_access_token|mp_refresh_token|api_key|authorization|secret|password|pin_hash|signature_url|payer|cardholder_name)($|_)/i;
const EMAIL_KEY = /(^|_)(email|correo|payer_email|user_email|actor_email|customer_email)($|_)/i;
const PHONE_KEY = /(^|_)(phone|whatsapp|celular|telefono|contact_value|customer_phone|mobile)($|_)/i;
const DOC_KEY = /(^|_)(dni|cuil|cuit|document|identification)($|_)/i;
const BANK_KEY = /(^|_)(alias|cbu|cvu|bank_account|account_number|deposit_details)($|_)/i;

export function maskEmail(value: unknown): string | null {
  const v = String(value ?? "").trim();
  if (!v) return null;
  const at = v.indexOf("@");
  if (at <= 0) return REDACTED_EMAIL;
  const local = v.slice(0, at);
  const domain = v.slice(at + 1);
  const tld = domain.split(".").pop() || "";
  return `${local.charAt(0)}***@${domain.charAt(0)}***.${tld}`;
}

export function maskPhone(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `***${digits.slice(-4)}` : REDACTED_PHONE;
}

export function maskDocument(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 3 ? `${"*".repeat(Math.max(digits.length - 3, 1))}${digits.slice(-3)}` : REDACTED_DOC;
}

export function maskBankAccount(value: unknown): string | null {
  const v = String(value ?? "").trim();
  if (!v) return null;
  const digits = v.replace(/\D/g, "");
  if (digits.length >= 16) {
    return `${digits.slice(0, 3)}${"*".repeat(Math.max(digits.length - 7, 1))}${digits.slice(-4)}`;
  }
  if (v.length <= 4) return "****";
  return `${v.slice(0, Math.min(3, v.length - 2))}****${v.slice(-2)}`;
}

export function sanitizeText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  let v = String(value);
  v = v.replace(/(?:bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, REDACTED_TOKEN);
  v = v.replace(/\b(?:APP_USR|TEST|APP|MCO|MLA)-[0-9A-Za-z_-]{10,}\b/gi, REDACTED_MP_KEY);
  v = v.replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})\b/gi, REDACTED_KEY);
  v = v.replace(/\b(cvv|cvc|security_code|codigo_seguridad)["':=\s]{1,6}[0-9]{3,4}\b/gi, `$1=${REDACTED_CVV}`);
  v = v.replace(/(?<!\d)(?:\d[ -]?){15,16}(?!\d)/g, REDACTED_CARD);
  v = v.replace(/(?<!\d)\d{22}(?!\d)/g, REDACTED_BANK);
  v = v.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED_EMAIL);
  v = v.replace(/(?<!\d)\+?54[\s-]?9[\s-]?(?:\d[\s-]?){10}(?!\d)/g, REDACTED_PHONE);
  v = v.replace(/(?<!\d)\+?54[\s-]?(?:\d[\s-]?){8,10}(?!\d)/g, REDACTED_PHONE);
  return v;
}

export function sanitizeValue(value: unknown, key = "", depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 8) return "[DEPTH_LIMIT]";
  if (typeof value === "string") {
    if (key === "dedupe_key") return sanitizeText(value);
    if (SENSITIVE_KEY.test(key)) return "[REDACTED]";
    if (EMAIL_KEY.test(key)) return maskEmail(value);
    if (PHONE_KEY.test(key)) return maskPhone(value);
    if (DOC_KEY.test(key)) return maskDocument(value);
    if (BANK_KEY.test(key)) return maskBankAccount(value);
    return sanitizeText(value);
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, key, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = sanitizeValue(v, k, depth + 1);
  }
  return out;
}

export function sanitizeMetadata(value?: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!value) return null;
  return sanitizeValue(value, "", 0) as Record<string, unknown>;
}
