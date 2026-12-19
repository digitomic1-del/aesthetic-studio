import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Server misconfigured" }, 500);

  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({} as any));
  const confirm = String((body as any)?.confirm || "").trim();
  if (confirm !== "DELETE") return json({ error: "Confirmation required" }, 400);

  const admin = createClient(supabaseUrl, serviceKey);
  const userId = userData.user.id;

  const { error: rpcError } = await admin.rpc("delete_studio_account_data", { target_user_id: userId });
  if (rpcError) return json({ error: "delete_failed", detail: rpcError.message }, 500);

  // Best-effort storage cleanup (private buckets)
  for (const bucket of ["studio-backups", "apk-releases"]) {
    try {
      const { data: files } = await admin.storage.from(bucket).list(userId, { limit: 1000 });
      if (files?.length) {
        const paths = files.map((f: any) => `${userId}/${f.name}`);
        await admin.storage.from(bucket).remove(paths);
      }
    } catch (_) {}
  }

  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) return json({ error: "auth_delete_failed", detail: delErr.message }, 500);

  return json({ ok: true });
});
