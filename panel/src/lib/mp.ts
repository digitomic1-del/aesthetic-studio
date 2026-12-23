import { createAdminClient } from "@/lib/supabase/admin";

export async function getOwnerMpToken(owner: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("booking_settings")
    .select("mp_access_token, mp_refresh_token, mp_token_expires_at, mp_user_id")
    .eq("owner", owner)
    .maybeSingle();
  if (!data) return null;
  let token = data.mp_access_token ? String(data.mp_access_token) : null;
  const refresh = data.mp_refresh_token ? String(data.mp_refresh_token) : null;
  const exp = data.mp_token_expires_at ? new Date(String(data.mp_token_expires_at)).getTime() : 0;
  if (token && (!exp || Date.now() < exp - 5 * 60 * 1000)) return token;
  const clientId = process.env.MP_CLIENT_ID;
  const clientSecret = process.env.MP_CLIENT_SECRET;
  if (!refresh || !clientId || !clientSecret) return token;
  const r = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refresh }),
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok || !j?.access_token) return token;
  token = String(j.access_token);
  const patch: any = {
    mp_access_token: token,
    mp_refresh_token: j.refresh_token ? String(j.refresh_token) : refresh,
    mp_token_expires_at: new Date(Date.now() + Number(j.expires_in || 15552000) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (j.user_id) patch.mp_user_id = String(j.user_id);
  await admin.from("booking_settings").update(patch).eq("owner", owner);
  return token;
}

export async function mpRequest(path: string, options: { method?: string; token: string; body?: any; idempotencyKey?: string }) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.token}`,
    "Content-Type": "application/json",
  };
  if (options.idempotencyKey) headers["X-Idempotency-Key"] = options.idempotencyKey;
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(String(j.message || j.error || `mp_${r.status}`));
  return j;
}
