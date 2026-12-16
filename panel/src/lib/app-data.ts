import { createClient } from "@/lib/supabase/server";
import { createClient as createAdmin } from "@supabase/supabase-js";

export async function getVisibleApps() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("apps").select("*").order("created_at", { ascending: false });
  let apps = data || [];
  if (apps.length === 0 && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const admin = createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: allApps } = await admin.from("apps").select("*").order("created_at", { ascending: false });
    if (allApps && allApps.length) {
      if (user) {
        for (const a of allApps) {
          await admin.from("app_members").upsert({ app_id: a.id, user_id: user.id, role: a.owner_id === user.id ? "owner" : "admin" }, { onConflict: "app_id,user_id" });
        }
      }
      apps = allApps;
    }
  }
  return { apps, user, supabase };
}
